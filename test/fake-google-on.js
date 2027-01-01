// Loaded with --import, so that a server started by a test talks to the stand-in for Google.
import { fakeGoogle } from './fake-google.js';
fakeGoogle();
