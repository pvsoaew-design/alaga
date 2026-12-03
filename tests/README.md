# ALAGA tests

End-to-end tests that run the real `index.html` in headless Chromium.
The Firebase SDK is swapped for an in-memory fake cloud that several
simulated phones share, so multi-device sync can be tested without
touching the live Firebase project.

```
npm i -D playwright && npx playwright install chromium
node tests/suite.js            # all tests
node tests/suite.js multi      # only tests whose name/area contains "multi"
```

Areas: Multi-device, Security, Data accuracy, Front end.
