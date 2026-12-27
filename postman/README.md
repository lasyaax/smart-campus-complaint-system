# Smart Campus Postman API tests

Import the collection and environment JSON files, select **Smart Campus - Local API**, then run the collection from top to bottom against BDF at localhost:5000.

Before running, privately enter the configured seeded-account passwords in the environment variables `staffPassword` and `adminPassword`. These values are blank in the exported template. The student test email/password are generated per run. The collection stores tokens from actual login responses; it does not fabricate authentication.

The main complaint remains until student, staff, admin, and persistence checks finish. The collection then deletes its separate Pending complaint and deletes only its own temporary student (and that test user's complaint). It does not alter seeded accounts. The final request logs a JSON summary to the Postman Console and stores it in `apiTestSummary`, including failed endpoint, actual status, expected result, and response message.
