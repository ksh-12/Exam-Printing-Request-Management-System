# Authenticating requests

To authenticate requests, include an **`Authorization`** header with the value **`"Bearer {YOUR_AUTH_TOKEN}"`**.

All authenticated endpoints are marked with a `requires authentication` badge in the documentation below.

Log in using POST /api/v1/auth/login to obtain an access_token. Use the token as Bearer authentication for protected endpoints.
