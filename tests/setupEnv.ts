// Runs before any test module is loaded — config.ts validates these at import time.
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = 'mongodb://127.0.0.1:1/never-connected';
process.env.CLERK_SECRET_KEY = 'sk_test_dummy';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.TERMS_VERSION = '1.0';
delete process.env.DEV_TESTING; // exercise the real Clerk code path (Clerk itself is mocked)
