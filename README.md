# Money: server

API for Money, an e-wallet web app where users register, pay each other by wallet number and chat about their payments.

**Stack:** Fastify 5, TypeScript, PostgreSQL, WebSocket. Client: [money-fe](https://github.com/lobt2000/money-fe)

## Run it

Needs Node.js 22.12 or newer.

| Command                             | What it does                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| `npm run dev:local`                 | Starts the API with a throwaway PostgreSQL and demo users. Nothing else to install |
| `npm run dev`                       | Starts the API with the database from `.env` and restarts on changes               |
| `npm run seed`                      | Adds the demo users to that database (refused in production)                       |
| `docker compose up --build`         | API and PostgreSQL in containers                                                   |
| `npm run build && npm start`        | Production build                                                                   |
| `npm test`                          | All tests, against a throwaway PostgreSQL                                          |
| `npm run lint`, `npm run typecheck` | Static checks                                                                      |

Copy `.env.example` to `.env` for your settings. Demo users and their password are in `scripts/seed-data.ts`.

## Database

Migrations in `src/db/migrations` run at startup, once each, and never drop data. To change the schema, add a
new numbered `.sql` file; do not edit one that has already been released.

## Rules worth knowing

- A payment starts as `Pending`. Money moves when the reciever accepts it; the sender can take back only their
  latest payment, and only while the reciever still has the money.
- Amounts and wallets of a status update always come from the stored transaction.
- Deposits and withdrawals are simulated: no card provider is connected, and only the last four digits are stored.
- A password change ends all sessions.
- Live chat keeps its connections in memory, so run a single instance.

## API

All paths start with `/api/v1`. Everything except `/auth` needs `Authorization: Bearer <accessToken>`.

| Method and path                                                                | Purpose                                           |
| ------------------------------------------------------------------------------ | ------------------------------------------------- |
| `POST /auth/register`, `/auth/login`, `/auth/verifyUser`                       | Account and session                               |
| `POST /auth/resendVerification`, `/auth/forgetPassword`, `/auth/resetPassword` | Emails and password reset                         |
| `DELETE /auth/delete`                                                          | Delete the current account                        |
| `GET /user`, `GET /user/forChat`                                               | Profile with balance; people to start a chat with |
| `GET /wallet`, `PUT /wallet/deposit`, `PUT /wallet/withdrawal`                 | Wallet                                            |
| `PUT /transaction/transact`, `PUT /transaction/statusUpdate`                   | Request a payment; accept, decline or revert it   |
| `GET /history?page&limit`, `GET /history/search?id`                            | Own history                                       |
| `GET /chat`, `POST /chat/create`, `DELETE /chat/:id`                           | Chats                                             |
| `GET /chat/message/:id?page&limit`, `POST /chat/message/add`                   | Messages                                          |

`GET /ws` opens the live chat. Send `{"meta":"join","token":"<accessToken>"}` first.
`GET /health` checks the database connection.
