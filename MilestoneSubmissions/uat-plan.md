# Diplomacy Online — User Acceptance Testing (UAT) Plan

**Course:** CSCI 3308 — Lab 10: Testing  
**Team:** The Diplomats  
**Repository:** https://github.com/The-Diplomats/Diplomacy    
**Prepared:** November 5, 2026  
**Updated:** December 3, 2026

## 1. Purpose and scope

Three planned user-facing features:

1. **Account registration:** create an account using the registration form (`/auth/register`).
2. **Account login:** sign in using an existing account (`/auth/login`).
3. **Game Rules Page:** read the rules and return to the application (`/rules`; related to frontend issue #24).

## 2. Acceptance criteria

### Feature A — Registration
- A visitor can provide a display name, unique email, password, and matching password confirmation and submit the form.
- A successful registration signs the user in and navigates to the lobby page; the user can sign in with the created credentials after logging out or on another device.
- A missing required field or mismatched passwords prevents registration and displays actionable feedback.

### Feature B — Login
- A registered user can enter their email and password and be authenticated and redirected to the lobby page.
- Invalid credentials do not grant access and result in comprehensible feedback.
- Password input is visually masked while entered.

### Feature C — Game Rules Page (Issue #24)
- A visitor can open the Game Rules Page from the lobby page or by navigating directly to /rules.
- The page clearly describes the objective (18 supply centers), diplomacy, orders, order resolution, retreats/adjustments, and winning/draw conditions.
- The page provides a functioning way back to the lobby.

## 3. Test environment and schedule

- **Environment:** Deployed environment (https://app.diplomacy.gg)
- **Setup Instructions:** Navigate tester to https://app.diplomacy.gg
- **Browser/device:** Google Chrome or Mozilla Firefox on a desktop or laptop computer.
- **Application version/commit:** To be recorded at execution: `Version 1.5.0, Commit 716fd4c04886ab597c4f29f2869195cf4bd904ae`.

## 4. Testers and responsibilities

Recruit representative users outside the implementation team when feasible, such as classmates who have not worked on these features. **The lab does not require two different testers**: T1 and T2 are planned IDs and may be assigned to one person if necessary. If teammates act as proxies, document that limitation.

| Tester ID | User Characteristics | Responsibility |
| --- | --- | --- |
| T1 | University student outside the course | Registration and login scenarios |
| T2 | University student outside the course | Game Rules Page scenarios |

**Recruitment/coordinator:** Assigned team member: `Deven Chen`.

## 5. UAT test cases

| Test ID | Feature / requirement | Acceptance criterion | Preconditions | Test data | User steps | Expected result | Tester ID | Actual result | Status | Issue / follow-up |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| UAT-01-1 | Registration / account creation | Required fields are identified; password being empty blocks account creation | Registration page `/auth/register` is open; user is not signed in | Unique test display name and email; password left blank; password confirmation left blank | 1. Open `/auth/register`.<br>2. Enter a unique display name and email.<br>3. Leave the password and confirm password fields blank.<br>4. Submit. | Registration does not complete; feedback identifies the missing password; user can correct the form. | T1 | Registration did not complete and an appropriate message was displayed | Pass | None |
| UAT-01-2 | Registration / account creation | Valid details create an account and provide confirmation | Registration page `/auth/register` is open; user is not signed in; test email not previously registered | Display name: `UAT Player`; email: unique disposable test email; password: `Password123!`; confirmation: `Password123!` | 1. Open `/auth/register`.<br>2. Enter all required fields.<br>3. Click **Create account**.<br>4. Confirm email via emailed code.<br>5. Observe that browser navigates to the lobby page | Registration succeeds; user is directed to the lobby page; new credentials can be used to sign in. | T1 | Account was created successfully, though a few bumps were hit in the email verification part of the registration process | Pass | Tester could not paste the verification code but had to type it in manually or use the email verification link. Changing the email in the email verification screen does not actually send a new verification email to the new email. |
| UAT-02-1 | Login / authentication | Valid registered credentials grant authenticated access to the application | App running; user not signed in; test account created and confirmed | Email: registered disposable test email; password: matching test password | 1. Open `/auth/login`.<br>2. Enter valid credentials.<br>3. Click **Sign in**. | User is successfully authenticated and reaches the intended lobby page. | T1 | Tester was able to successfully authenticate with the test credentials. | Pass | Usernames are not censored for profanity like chat messages are. |
| UAT-02-2 | Login / authentication | User is not authenticated with an incorrect password | App running; user not signed in; test account created and confirmed | Email: registered disposable test email; password: `wrongpassword` | 1. Open `/auth/login`.<br>2. Enter the registered email and incorrect password.<br>3. Click **Sign in**. | Sign-in is rejected; clear error feedback appears; user does not gain authenticated access. | T1 | Sign in was rejected with a clear error message | Pass | None |
| UAT-03-1 | Game Rules / view rules | Users can access and understand the rules page | Game Rules Page integrated in the production build; app running; user is signed in | Test user account credentials | 1. Open `/lobby`.<br>2. Click **How to Play** (or visit `/rules` directly).<br>3. Read the sections. | `/rules` loads without error and displays the objective (18 supply centers), diplomacy, orders, resolution, retreats/adjustments, and winning/draw conditions in readable sections. User understands the basic points of the game | T2 | Tester was able to open and read the rules page | Pass | The rules page was not specific enough for the tester to understand how Diplomacy works. |
| UAT-03-2 | Game Rules / return navigation | Users can leave the rules page and return to the lobby page | Rules page `/rules` is open| No special test data required | 1. Open `/rules`.<br>2. Click **Back to Lobby**.<br>3. Confirm the URL and lobby content. | User reaches `/lobby` without a broken link, blank page, or unexpected error. | T2 | Tester easily knew how to navigate back to the lobby page and did so. | Pass | None |
