# Money: server

API for Money, an e-wallet web app where users register, pay each other by wallet number and chat about their payments.

**Stack:** Fastify, TypeScript, PostgreSQL, WebSocket. Client: [money-fe](https://github.com/lobt2000/money-fe)

Copy `.env.example` to `.env` and fill in your values before the first run.

## Requirements to launch the project

    1. Node.js: Install Node.js (v12+ is recommended for Fastify).
    2. Package Manager: Use either npm or yarn to manage dependencies.
    3. PostgreSQL: Ensure PostgreSQL is installed and running. You can install it locally or use a cloud-hosted service like AWS RDS, Heroku Postgres, or others.

## Commands to run the project:

    For build project : npm run build

    For only run : Run `npm run start` for a dev server. Navigate to `http://[::1]:3000`.

## Description of the project

The Money Platform is a comprehensive financial management system designed to provide users with a seamless and secure way to handle their digital transactions. Here’s an overview of its key features:

    User Registration and E-Wallet Management:

        User Accounts: Each user can register on the platform to create a personal account.
        E-Wallets: Upon registration, users are assigned their own e-wallet, which serves as a digital repository for their funds.

    Financial Transactions:

        Peer-to-Peer Payments: Users can transfer money to other users using their e-wallet numbers, facilitating easy and direct financial transactions.
        Deposits and Withdrawals: The platform supports depositing money into and withdrawing funds from users' e-wallets to and from their credit cards, ensuring flexible management of funds.

    Communication:

        In-App Chat: Users can engage in real-time conversations within the platform, allowing them to discuss their financial operations and transactions securely with other wallet owners.
