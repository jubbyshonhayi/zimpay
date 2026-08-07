# ZimPay

A modern digital wallet and merchant payment platform built with **Django** and **React**.

ZimPay is a fintech project designed to simulate a real-world digital payments ecosystem. It supports personal wallets, merchant accounts, QR payments, linked bank/mobile money accounts, transaction history, and secure wallet management while following a scalable architecture for future production deployment.

---

# Table of Contents

- About
- Features
- Technology Stack
- Project Structure
- Installation
- Running the Project
- Screenshots
- Roadmap
- Author
- License

---

# About

ZimPay is being developed as a practical fintech system that demonstrates how digital payments can be managed securely.

The project currently includes:

- Personal Wallets
- Merchant Accounts
- QR Code Payments
- Transaction PIN Security
- Linked Accounts
- Merchant Dashboard
- Transaction History
- Wallet Management

The long-term vision is to evolve ZimPay into a production-ready fintech platform capable of integrating with real banking systems and mobile money providers such as EcoCash.

---

# Features

### Personal Accounts

- User Registration & Login
- Secure Authentication
- Personal QR Code
- QR Payments
- Send Money
- Deposit
- Withdraw
- Linked Accounts
- Transaction PIN
- Transaction History
- Wallet Management
- Settings

---

### Merchant Accounts

- Become Merchant
- Merchant Dashboard
- Merchant Wallets (USD & ZWL)
- Merchant QR Code
- Merchant Settings
- Merchant Transaction History
- Merchant Analytics
- Business Payments

---

### Security

- Transaction PIN Verification
- Protected Routes
- Authentication Context
- Secure API Requests
- Merchant Isolation
- Personal Wallet Isolation

---

# Technology Stack

## Backend

- Python
- Django
- Django REST Framework
- SQLite (Development)

---

## Frontend

- React
- Vite
- React Router
- Axios

---

## Future Stack

- PostgreSQL
- Redis
- Docker
- Celery
- Nginx
- AWS
- EcoCash Integration
- OneMoney Integration
- Banking APIs

---

# Project Structure

```text
ZIM_PAY/
│
├── accounts/                 # User authentication, profiles and linked accounts
├── core/                     # Django settings and shared configuration
├── merchants/                # Merchant management and business accounts
├── transactions/             # Transaction processing and history
├── wallet/                   # Personal and merchant wallet management
├── zim_pay/                  # Django project configuration
│
├── frontend/
│   ├── src/
│   │   ├── components/       # Reusable React components
│   │   ├── context/          # Authentication & global state
│   │   ├── pages/            # Application pages
│   │   ├── services/         # API communication
│   │   ├── utils/            # Helper functions
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   │
│   ├── package.json
│   ├── vite.config.js
│   └── index.html
│
├── .gitignore
├── manage.py
├── requirements.txt
└── README.md
```

> Development files such as `.venv`, `node_modules`, `dist`, `__pycache__`, `.vscode`, and the local SQLite database are excluded from version control through `.gitignore`.

---

# Installation

## Clone the repository

```bash
git clone https://github.com/YOUR_USERNAME/ZimPay.git
```

```bash
cd ZimPay
```

---

## Backend Setup

Create a virtual environment

```bash
python -m venv .venv
```

Activate it

Windows

```bash
.venv\Scripts\activate
```

Linux / macOS

```bash
source .venv/bin/activate
```

Install dependencies

```bash
pip install -r requirements.txt
```

Run migrations

```bash
python manage.py migrate
```

Start the backend

```bash
python manage.py runserver
```

---

## Frontend Setup

Navigate into the frontend

```bash
cd frontend
```

Install packages

```bash
npm install
```

Run the development server

```bash
npm run dev
```

---

# Screenshots

Screenshots will be added as development progresses.

---

# Current Development Status

Current Version

```
v1.0.0 (MVP)
```

Completed

- Authentication
- Wallets
- Merchant Registration
- Merchant Dashboard
- QR Payments
- Linked Accounts
- Transaction PIN
- Transactions
- Settings

Currently Working On

- Merchant Money Movement
- Merchant Scan to Pay
- Merchant Deposits
- Merchant Withdrawals
- Transfer to Personal Wallet
- System Audit & Refactoring

---

# Roadmap

## Phase 1 — MVP ✅

- Authentication
- Wallets
- Merchant Accounts
- QR Payments
- Linked Accounts
- Dashboard

---

## Phase 2

- Complete Merchant Money Movement
- Merchant Scan to Pay
- Merchant Withdrawals
- Merchant Deposits
- Merchant Transfers

---

## Phase 3

System Refactoring

- Remove duplicate code
- Remove dead code
- Clean project structure
- Improve architecture
- Optimize APIs
- Improve frontend performance

---

## Phase 4

Production Fintech Foundation

- PostgreSQL
- Redis
- Docker
- Audit Logs
- Notifications
- Fraud Detection
- Real Ledger
- Banking Integrations
- EcoCash
- OneMoney

---

## Phase 5

Production Deployment

- CI/CD
- Monitoring
- Logging
- Backup Strategy
- Cloud Deployment

---

# Author

**Jubilant Shonhayi**

Computer Science Student

KIIT University

Zimbabwe 🇿🇼

---

# License

This project is developed for educational and portfolio purposes.

Future licensing will be determined as the project evolves.