"""Owner-only loopback OAuth enrollment and local refresh broker (POSIX)."""
import argparse
import base64
from contextlib import contextmanager
import fcntl
import hashlib
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import secrets
import stat
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, build_opener
from uuid import UUID
import webbrowser

from urllib.request import HTTPRedirectHandler


class NoRedirect(HTTPRedirectHandler):
    # Never relay an account authorization header to a redirect target.
    def redirect_request(self, *args):
        return None

SITE = Path(__file__).resolve().parents[1]
GOOGLE_SCOPE = "https://www.googleapis.com/auth/"


class GrantError(Exception):
    pass


def private_dir(path):
    path = Path(path).expanduser().absolute()
    if path.is_symlink() or path.resolve().is_relative_to(SITE):
        raise GrantError("Choose private storage outside the site")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    st = path.stat()
    if st.st_uid != os.getuid() or stat.S_IMODE(st.st_mode) != 0o700:
        raise GrantError("Owner grant directory requires mode 0700")
    return path.resolve()


def private_json(path):
    path = Path(path)
    st = path.lstat()
    if (not stat.S_ISREG(st.st_mode) or st.st_uid != os.getuid()
            or st.st_mode & 0o077 or path.resolve().is_relative_to(SITE)):
        raise GrantError("Use an owner-only private file outside the site")
    return json.loads(path.read_text())


def provider_settings(provider, organizer=False):
    if provider == 'google':
        client = private_json(os.environ['BOOKING_GOOGLE_CLIENT_FILE'])['installed']
        scopes = ['openid', GOOGLE_SCOPE+'userinfo.email', GOOGLE_SCOPE+'calendar.events.freebusy']
        if organizer:
            scopes.append(GOOGLE_SCOPE+'calendar.events.owned')
            if os.environ.get('BOOKING_EMAIL_PROVIDER') == 'gmail':
                scopes.append(GOOGLE_SCOPE+'gmail.send')
        return dict(client_id=client['client_id'], client_secret=client.get('client_secret'),
                    auth='https://accounts.google.com/o/oauth2/v2/auth',
                    token='https://oauth2.googleapis.com/token', scopes=scopes)
    if provider != 'outlook':
        raise GrantError("Unsupported provider")
    tenant = str(UUID(os.environ['BOOKING_MS_TENANT_ID']))
    base = 'https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0/'
    return dict(client_id=str(UUID(os.environ['BOOKING_MS_CLIENT_ID'])),client_secret=None,
                auth=base+'authorize',token=base+'token',scopes=['offline_access','User.Read','Calendars.ReadBasic'])


def http_json(url, fields=None, token=None):
    req = Request(url, data=urlencode(fields).encode() if fields is not None else None,
                  headers={'Authorization':'Bearer '+token} if token else {})
    try:
        with build_opener(NoRedirect()).open(req, timeout=20) as r:
            return json.load(r)
    except HTTPError as error:
        try: code = json.loads(error.read(8192)).get('error')
        except (ValueError, UnicodeError): code = None
        if code in ('invalid_grant','interaction_required','consent_required'):
            raise GrantError("Grant expired or revoked. Enroll this account again.") from None
        raise GrantError("Provider authorization request failed") from None
    except (URLError, TimeoutError, OSError, ValueError):
        raise GrantError("Provider authorization unavailable") from None


def identity(provider, token, account, http):
    if provider == 'google':
        user = http('https://openidconnect.googleapis.com/v1/userinfo', token=token)
        if user.get('email_verified') is not True: raise GrantError("Unverified Google email")
        aliases = [user.get('email')]
        subject = user.get('sub')
    else:
        user = http('https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName', token=token)
        aliases = [user.get('mail'), user.get('userPrincipalName')]
        subject = user.get('id')
    if not subject or account.casefold() not in [s.casefold() for s in aliases if s]:
        raise GrantError("Sign-in did not match the selected account")
    return subject


def challenge(verifier):
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()


def callback(query, expected):
    params = parse_qs(query)
    states = params.get('state', [])
    if len(states) != 1 or not secrets.compare_digest(states[0].encode(), expected.encode()):
        return None
    if 'error' in params:
        raise GrantError("Owner sign-in was declined")
    codes = params.get('code', [])
    return codes[0] if len(codes) == 1 else None


TIM = {  # Tim, the Ask for a time character: arms and mouth per mood (src/surfaces/tim.js)
    True: ('M30 52 L15 32 M90 52 L105 32', 'M47 68 Q60 86 73 68'),
    False: ('M30 66 L14 56 M90 66 L106 56', 'M50 75 Q60 69 70 75'),
}


def consent_page(connected):
    """The page the owner's browser lands on after calendar consent, in the Ask for a time brand."""
    arms, mouth = TIM[connected]
    say, line = (("All connected. Thanks!", "I can see when you're busy now. "
                  "Head back to the setup terminal to finish.") if connected else
                 ("Hmm, that didn't connect.", "Nothing was saved. "
                  "Head back to the setup terminal to try again."))
    navy = '#1F2340'
    tim = (f'<svg width="110" height="110" viewBox="0 0 120 120" role="img" aria-label="Tim">'
           f'<path d="M50 96 L48 112 M70 96 L72 112 {arms}" fill="none" stroke="{navy}" '
           f'stroke-width="5" stroke-linecap="round"/><circle cx="60" cy="62" r="36" fill="#FFC83D" '
           f'stroke="{navy}" stroke-width="5"/><path d="M60 31 V36 M60 88 V93 M29 62 H34 M86 62 H91" '
           f'fill="none" stroke="{navy}" stroke-width="3" stroke-linecap="round"/><circle cx="49" cy="57" r="4.5" fill="{navy}"/>'
           f'<circle cx="71" cy="57" r="4.5" fill="{navy}"/><path d="{mouth}" fill="none" '
           f'stroke="{navy}" stroke-width="4" stroke-linecap="round"/></svg>')
    return ('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" '
            'content="width=device-width,initial-scale=1"><title>Calendar consent</title><style>'
            f'html{{font:500 1.05rem/1.5 Nunito,system-ui,sans-serif;color:{navy};background:#DFF1FF}}'
            'main{max-width:30rem;margin:10vh auto;padding:0 1rem}'
            f'.card{{background:#fff;border:3px solid {navy};border-radius:22px;padding:1.5rem}}'
            "h1{margin:.4rem 0;font:800 1.9rem/1.1 'Baloo 2',system-ui,sans-serif}"
            f'</style><main><div class="card">{tim}<h1>{say}</h1><p>{line}</p></div></main></html>'
            ).encode()


def interactive_code(settings, provider, account):
    verifier, state = secrets.token_urlsafe(64), secrets.token_urlsafe(32)
    result = {}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args): pass

        def do_GET(self):
            uri = urlsplit(self.path)
            try:
                code = callback(uri.query,state) if uri.path == '/callback' else None
                if code: result['code'] = code
            except GrantError:
                result['declined'] = True
            self.send_response(200 if result else 400)
            self.send_header('Cache-Control','no-store')
            self.send_header('Referrer-Policy','no-referrer')
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.send_header('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'")
            self.end_headers()
            self.wfile.write(consent_page(bool(result.get('code'))))

    with HTTPServer(('127.0.0.1',0),Handler) as server:
        server.timeout = 1
        host = 'localhost' if provider == 'outlook' else '127.0.0.1'
        redirect = f'http://{host}:{server.server_port}/callback'
        args = dict(client_id=settings['client_id'], response_type='code', redirect_uri=redirect,
                    scope=' '.join(settings['scopes']), state=state, code_challenge=challenge(verifier),
                    code_challenge_method='S256', login_hint=account,
                    prompt='consent' if provider=='google' else 'select_account')
        if provider == 'google': args['access_type'] = 'offline'
        if not webbrowser.open(settings['auth']+'?'+urlencode(args)):
            raise GrantError("Could not launch the owner browser")
        deadline = time.monotonic()+300
        while not result and time.monotonic()<deadline: server.handle_request()
    if 'code' not in result: raise GrantError("Authorization expired or was declined")
    return dict(grant_type='authorization_code',code=result['code'],redirect_uri=redirect,code_verifier=verifier)


def write_grant(path, grant):
    fd, name = tempfile.mkstemp(dir=path.parent,prefix='.grant-')
    try:
        with os.fdopen(fd,'w') as f:
            json.dump(grant,f); f.flush(); os.fsync(f.fileno())
        os.replace(name,path)
        dirfd=os.open(path.parent, os.O_RDONLY)
        try: os.fsync(dirfd)
        finally: os.close(dirfd)
    finally:
        Path(name).unlink(missing_ok=True)


class OwnerBroker:
    def __init__(self, config, directory, *, http=http_json, settings=provider_settings):
        self.directory = private_dir(directory)
        self.accounts = {('google',g['account']): any(c['calendar_id']==config['destination']
                         for c in g['calendars']) for g in config['google']}
        self.accounts.update({('outlook',m['mailbox']):False for m in config['outlook']})
        self.http, self.settings = http, settings

    @contextmanager
    def locked(self, provider, account):
        if (provider,account) not in self.accounts:
            raise GrantError("Account is outside the selected conflict calendars")
        key = hashlib.sha256((provider+'\0'+account).encode()).hexdigest()
        path = self.directory/(key+'.json')
        fd = os.open(path.with_suffix('.lock'),os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,'r+') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            yield path, self.settings(provider,self.accounts[provider,account])

    def exchange(self, settings, fields):
        fields = dict(fields,client_id=settings['client_id'])
        if settings['client_secret']:fields['client_secret']=settings['client_secret']
        result = self.http(settings['token'],fields=fields)
        if (result.get('token_type','').casefold() != 'bearer' or not result.get('access_token')
                or int(result.get('expires_in',0)) <= 0):
            raise GrantError("Invalid token response")
        return result

    def accept(self, provider, account, settings, result, expected_subject=None):
        actual = identity(provider,result['access_token'],account,self.http)
        if expected_subject and actual != expected_subject:
            raise GrantError("Account identity changed")
        required=set(settings['scopes'])-{'openid','offline_access'}
        granted=set(result.get('scope','').split())
        if provider=='google' and 'email' in granted:granted.add(GOOGLE_SCOPE+'userinfo.email')
        if not granted.issuperset(required):
            raise GrantError("Required calendar consent is missing")
        return dict(subject=actual,access=result['access_token'],expires=time.time()+int(result['expires_in']),
                    scopes=sorted(required))

    def enroll(self, provider, account, authorize=interactive_code):
        with self.locked(provider,account) as (path,settings):
            old=private_json(path) if path.exists() else {}
            result=self.exchange(settings,authorize(settings,provider,account))
            verified=self.accept(provider,account,settings,result,old.get('subject'))
            if not result.get('refresh_token'):raise GrantError("Offline access was not granted")
            write_grant(path,dict(verified,refresh=result['refresh_token'],
                                  authority=settings['token'],client=settings['client_id']))

    def __call__(self, provider, account):
        with self.locked(provider,account) as (path,settings):
            if not path.exists(): raise GrantError("Enroll the selected account first")
            grant=private_json(path)
            if (grant['authority'] != settings['token'] or grant['client'] != settings['client_id']
                    or set(grant['scopes']) != set(settings['scopes'])-{'openid','offline_access'}):
                raise GrantError("Application or requested permissions changed; enroll again")
            if time.time()+90 < grant['expires']: return grant['access']
            result=self.exchange(settings,dict(grant_type='refresh_token',refresh_token=grant['refresh']))
            if result.get('refresh_token'):
                grant.update(refresh=result['refresh_token'],expires=0,access='')
                write_grant(path,grant)
            if 'scope' not in result: result['scope']=' '.join(grant['scopes'])
            verified=self.accept(provider,account,settings,result,grant['subject'])
            write_grant(path,dict(grant,**verified))
            return verified['access']


def main():
    p=argparse.ArgumentParser(description="Enroll one selected owner account via the system browser.")
    p.add_argument('--config',required=True,type=Path)
    p.add_argument('--provider',choices=['google','outlook'],required=True)
    p.add_argument('--index',type=int,required=True,help='One-based account position in the private provider config')
    a=p.parse_args()
    os.umask(0o077)
    try:
        config=json.loads(a.config.read_text())
        broker=OwnerBroker(config,os.environ['BOOKING_GRANT_DIR'])
        if a.index<1:raise ValueError()
        account=config[a.provider][a.index-1]['account' if a.provider=='google' else 'mailbox']
        broker.enroll(a.provider,account)
    except (GrantError,OSError,KeyError,ValueError,IndexError) as error:
        p.exit(1,(str(error) if isinstance(error,GrantError) else 'Invalid private enrollment configuration')+'\n')
    print("Account verified and offline grant saved.")


if __name__=='__main__':
    main()
