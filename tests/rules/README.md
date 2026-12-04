# Firestore rules tests

Checks `../../firestore.rules` in the Firebase emulator against every way
the app reads and writes the cloud: sign-up, sync, the Pagsusuri calculator,
Admin listeners, PIN reset and claim, farm delete, and what strangers cannot do.

```
cd tests/rules
npm i firebase-tools@13 @firebase/rules-unit-testing@3 firebase@10
npx firebase emulators:exec --only firestore --project alaga-rules-test "node rules.test.mjs"
```

Needs Java. Run it after every change to the rules, before publishing them.
