# Diplomacy Online

Nathaniel Blucher, Deven Chen, Brynne Geittmann, Rez Haleem, and Justin Kurtz

## Project Description

Diplomacy is a war game set in Europe in the years leading to the first world war where players contend for control of key cities through negotiation, strategy, and betrayal. Diplomacy Online will be a web-based version of the 1950s board game. It is an online multiplayer strategy game for 2-7 players that includes a chat for in game communication. Players compete to capture 18 supply centers across the board. Diplomacy Online integrates AI chat bots into the game who can negotiate and lie along with human Players. 

## Project Tracking

https\://github.com/orgs/The-Diplomats/projects/1

**![](MilestoneSubmissions/ProjectTrackerIncomplete.png)**
**![](MilestoneSubmissions/ProjectTrackerComplete.png)**

Demo video link:  
[diplomacy-demo](https://1drv.ms/v/c/21f7a2819b5b094e/IQB1_vtZMsLHQoCGBKP1WpZUARJK-hLhRKeffX7FMxyzuoE?e=UPhfrC)

https\://github.com/The-Diplomats/Diplomacy

## Contributions by Team Member

Nathaniel Blucher: Constructed backend and assisted in the database functionality for phases, player order, AI memory, and chat messages. Created test cases for those features to prove functionality of database. 

Deven Chen: Used ReactJS, TypeScript, OpenAPI, socket.IO and TanStack Query to implement public and private game chat functionality and features. Patched some resulting security issues with how TanStack Query and Socket.IO interact with each other and the session. Conducted UAT testing with real users outside of the course.

Brynne Geittmann: Created Login and Registration pages end to end with third party authentication options for Google and Microsoft accounts. Enforced security features on API end points and rules for account registration to prevent abuse of certain site rules. Wrote test cases for those features.

Rez Haleem: Created the phase resolution logic, the ruleset engine and DATC tests for taking all orders of a turn and then calculating the next board state with resolved orders. Setup the cloud environments for Azure, Neon, Upstash, Groq and Cloudflare. Setup automatic deployments to our 3 environments (dev, stage and prod) via GitHub Actions workflows that trigger on PR merges and tag releases. Introduced string repo rules, PR policies and auto notifications of Pull Requests, Releases and Promotions to stage and productions environments. 

Justin Kurtz: Created the openAPI functions and used typescript and reactJS to help create the front  end for the board and lobby.

## Use Case Diagram

```mermaid
graph LR
    Player((Player))
    Creator((Creator))
    Admin((Admin))
    Player --> UC1[Register / Login]
    Player --> UC2[Browse lobby]
    Player --> UC3[Join game via code or lobby]
    Player --> UC4[Submit orders]
    Player --> UC5[Chat 1:1 or public]
    Player --> UC6[Mark Ready / Skip-grace]
    Player --> UC7[Vote draw]
    Creator --> UC8[Create game]
    Creator --> UC9[Start game early with AI fill]
    Admin --> UC10[View queue status]
    Admin --> UC11[Retry failed job]
```
If the graph doesn't load it can also be found under Use Cases in the [Design_Doc](https://github.com/The-Diplomats/Diplomacy/blob/main/MilestoneSubmissions/DESIGN_DOC.md)

## Wireframes

**![](https://github.com/The-Diplomats/Diplomacy/blob/main/MilestoneSubmissions/wireframes.webp)**
(If any of the images don't load correctly you can also see them here https://github.com/The-Diplomats/Diplomacy/tree/main/MilestoneSubmissions)

## Test Results

[https\://github.com/The-Diplomats/Diplomacy/blob/main/MilestoneSubmissions/TESTS.md](https://github.com/The-Diplomats/Diplomacy/blob/main/MilestoneSubmissions/TESTS.md)

The registration, login, and rules pages were tested by two people outside the course. During the testing, a few UI issues became apparent. Account registration requires an email verification, which sends an email with a code to the user’s email. The test user was unable to copy and paste the code into the verification field, it had to instead be typed out digit-by-digit. In addition, the test user tried to change the email they were registering with halfway through the registration process, which the site allowed him to do, but a verification email was never sent to the new email.  

The person who tested the game rules page navigation and content was able to navigate to and from the rules page without issue but was not able to understand how to play the game from just what was listed on the rules page. That was a great example of why user testing is so important. No E2E or Vitest tests would have caught a content error like that, but it was easily caught by our second test user.

Deployment

app.diplomacy.gg

