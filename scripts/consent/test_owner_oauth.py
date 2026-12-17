import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

from owner_oauth import OwnerBroker, GrantError, callback, challenge, private_json, private_dir, write_grant


class OAuthTest(unittest.TestCase):
    account='owner@example.invalid'
    def setUp(self):
        d=tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.directory=Path(d.name)/'grants'
        self.subject='subject1'
        self.email=self.account
        self.scope='read'
        self.refresh_error=False
        self.calls=[]
        self.config={'destination':'dest','google':[{'account':self.account,'calendars':[{'calendar_id':'dest'}]}],
                     'outlook':[{'mailbox': self.account}]}
        self.broker=OwnerBroker(self.config,self.directory,http=self.http,settings=self.settings)

    def settings(self,provider,organizer):
        return dict(scopes=['read'],client_id='app',client_secret=None,token='https://token.test')

    def http(self,url,fields=None,token=None):
        if token:
            if url.startswith('https://graph.'):
                return {'id':self.subject,'mail':self.email}
            return {'sub':self.subject,'email':self.email,'email_verified':True}
        self.calls.append(fields['grant_type'])
        if self.refresh_error:raise GrantError('Grant expired or revoked')
        return {'access_token':'valid','refresh_token':'rotated' if fields['grant_type']=='refresh_token' else 'initial',
                'scope':self.scope,'token_type':'Bearer','expires_in':3200}

    def enroll(self,provider='google'):
        self.broker.enroll(provider,self.account,lambda *_:dict(grant_type='authorization_code',code='test'))

    def expire(self):
        path=next(self.directory.glob('*.json'));grant=private_json(path)
        write_grant(path,dict(grant,expires=0));return path

    def test_pkce_and_state(self):
        self.assertEqual(challenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
        self.assertEqual(callback('state=abc&code=reply','abc'),'reply')
        for q in ['code=x','state=abc&state=abc&code=x','state=no&code=x','state=abc&code=1&code=2']:
            self.assertIsNone(callback(q,'abc'))
        with self.assertRaises(GrantError):callback('state=abc&error=denied','abc')

    def test_cache_and_serialized_refresh(self):
        self.enroll()
        self.assertEqual(self.broker('google',self.account),'valid')
        path=self.expire()
        with ThreadPoolExecutor(4) as ex:
            self.assertEqual(list(ex.map(lambda _: self.broker('google',self.account),range(4))),['valid']*4)
        self.assertEqual(self.calls,['authorization_code','refresh_token'])
        self.assertEqual(private_json(path)['refresh'],'rotated')
        self.assertEqual(path.stat().st_mode & 0o777,0o600)

    def test_declined_scopes_or_wrong_account_do_not_enroll(self):
        self.scope='unrelated'
        with self.assertRaises(GrantError):self.enroll()
        self.scope='read';self.email='someone@example.invalid'
        with self.assertRaises(GrantError):self.enroll('outlook')
        self.assertFalse(list(self.directory.glob('*.json')))

    def test_refresh_failure_stays_closed(self):
        self.enroll('outlook');path=self.expire();self.refresh_error=True
        with self.assertRaises(GrantError):self.broker('outlook',self.account)
        self.assertEqual(private_json(path)['refresh'],'initial')
        self.refresh_error=False;self.subject='different'
        with self.assertRaises(GrantError):self.broker('outlook',self.account)
        self.assertFalse(private_json(path)['access'])
        self.assertEqual(private_json(path)['refresh'],'rotated')

    def test_unsafe_permissions_and_unselected_accounts(self):
        with self.assertRaises(GrantError):self.broker('google','someone@example.invalid')
        self.enroll();path=next(self.directory.glob('*.json'));path.chmod(0o644)
        with self.assertRaises(GrantError):self.broker('google',self.account)
        self.directory.chmod(0o755)
        with self.assertRaises(GrantError):private_dir(self.directory)
