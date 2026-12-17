import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Link, MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const apiModuleId = '\0zim-pay-test-api';
const apiModule = `
const record = (name, value, ...args) => {
  globalThis.__zimPayApiCalls.push({ name, args });
  return Promise.resolve(value);
};
const merchant = {
  merchant_id: 'M123',
  wallets: [
    { currency: 'USD', balance: '100.00' },
    { currency: 'ZWL', balance: '100.00' },
  ],
};
const linkedAccounts = {
  data: {
    data: {
      linked_accounts: [
        { id: 7, currency: 'USD', provider_display: 'Bank', account_name: 'Main account' },
      ],
    },
  },
};
const success = {
  data: {
    data: {
      reference: 'TEST-REFERENCE',
      transaction: { external_funds_moved: true },
    },
  },
};

export const authLogin = () => record('authLogin', {});
export const authRegister = () => record('authRegister', {});
export const fetchCurrentUser = () => record('fetchCurrentUser', {});
export const getMyMerchant = () => record('getMyMerchant', { data: { data: merchant } });
export const getLinkedAccounts = () => record('getLinkedAccounts', linkedAccounts);
export const merchantDeposit = (...args) => record('merchantDeposit', success, ...args);
export const merchantWithdraw = (...args) => record('merchantWithdraw', success, ...args);
export const merchantTransferToPersonal = (...args) => record('merchantTransferToPersonal', success, ...args);
export const getMerchantTransactions = () => record('getMerchantTransactions', {
  data: { data: { transactions: [], pagination: { total_pages: 0, total_count: 0 } } },
});
`;

let vite;
let App;
let AuthProvider;
let getMerchantActionDefinition;

before(async () => {
  vite = await createServer({
    plugins: [{
      name: 'zim-pay-test-api',
      enforce: 'pre',
      resolveId(source) {
        return source === '../services/api' || source.endsWith('/services/api')
          ? apiModuleId
          : null;
      },
      load(id) {
        return id === apiModuleId ? apiModule : null;
      },
    }],
    server: { middlewareMode: true },
    appType: 'custom',
  });

  ({ default: App } = await vite.ssrLoadModule('/src/App.jsx'));
  ({ AuthProvider } = await vite.ssrLoadModule('/src/context/AuthContext.jsx'));
  ({ getMerchantActionDefinition } = await vite.ssrLoadModule('/src/pages/MerchantMoneyAction.jsx'));
});

after(async () => {
  await vite?.close();
});

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

async function flushRender() {
  for (let index = 0; index < 20; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function mountApp(path, user) {
  const localStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  if (user) {
    localStorage.setItem('zimPayUser', JSON.stringify(user));
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStorage,
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { sessionStorage },
  });
  globalThis.__zimPayApiCalls = [];

  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(
        MemoryRouter,
        { initialEntries: [path] },
        React.createElement(AuthProvider, null, React.createElement(App))
      )
    );
    await flushRender();
  });
  return renderer;
}

async function unmountApp(renderer) {
  if (renderer) {
    await act(async () => renderer.unmount());
  }
  delete globalThis.localStorage;
  delete globalThis.window;
  delete globalThis.__zimPayApiCalls;
}

function nodeText(node) {
  return node.children.map((child) => (
    typeof child === 'string' ? child : nodeText(child)
  )).join('');
}

function headingText(renderer) {
  return renderer.root.findAllByType('h1').map(nodeText).join(' ');
}

const authenticatedUser = { full_name: 'Test User', pin_set: true };

test('all supported merchant actions retain their configuration and submit through the matching API', async () => {
  const cases = [
    { action: 'deposit', operation: 'merchant-deposit', api: 'merchantDeposit', pin: false, linkedAccount: true },
    { action: 'withdraw', operation: 'merchant-withdrawal', api: 'merchantWithdraw', pin: true, linkedAccount: true },
    { action: 'transfer-to-personal', operation: 'merchant-transfer-to-personal', api: 'merchantTransferToPersonal', pin: true, linkedAccount: false },
  ];

  for (const item of cases) {
    const definition = getMerchantActionDefinition(item.action);
    assert.ok(definition, `${item.action} should be supported`);
    assert.equal(definition.operation, item.operation);
    assert.equal(definition.needsPin, item.pin);
    assert.equal(definition.needsLinkedAccount, item.linkedAccount);

    let renderer;
    try {
      renderer = await mountApp(`/merchant/${item.action}`, authenticatedUser);
      assert.match(headingText(renderer), new RegExp(definition.title));

      const amountInput = renderer.root.findAllByType('input')
        .find((input) => input.props.type === 'number');
      await act(async () => {
        amountInput.props.onChange({ target: { value: '10' } });
        if (item.linkedAccount) {
          renderer.root.findByType('select').props.onChange({ target: { value: '7' } });
        }
      });

      const form = renderer.root.findByType('form');
      await act(async () => {
        await form.props.onSubmit({ preventDefault() {} });
        await flushRender();
      });

      if (item.pin) {
        const pinInput = renderer.root.findAllByType('input')
          .find((input) => input.props.type === 'password');
        await act(async () => {
          pinInput.props.onChange({ target: { value: '1234' } });
        });
        await act(async () => {
          const confirmButton = renderer.root.findAllByType('button')
            .find((button) => nodeText(button).trim() === 'Confirm PIN');
          assert.ok(confirmButton);
          await confirmButton.props.onClick();
          await flushRender();
        });
      }

      const submittedCalls = globalThis.__zimPayApiCalls
        .filter((call) => call.name === item.api);
      assert.equal(submittedCalls.length, 1);
      const [payload, idempotencyKey] = submittedCalls[0].args;
      assert.equal(payload.amount, 10);
      assert.equal(payload.currency, 'USD');
      assert.equal(payload.linked_account_id, item.linkedAccount ? 7 : undefined);
      assert.equal(payload.transaction_pin, item.pin ? '1234' : undefined);
      assert.equal(typeof idempotencyKey, 'string');
      assert.ok(idempotencyKey.length > 0);
    } finally {
      await unmountApp(renderer);
    }
  }
});

test('unsupported merchant actions render no form and make no API requests', async () => {
  assert.equal(getMerchantActionDefinition('unsupported-action'), null);
  let renderer;
  try {
    renderer = await mountApp('/merchant/unsupported-action', authenticatedUser);
    assert.match(headingText(renderer), /Unsupported merchant action/);
    assert.equal(renderer.root.findAllByType('form').length, 0);
    assert.equal(globalThis.__zimPayApiCalls.length, 0);
    const dashboardLink = renderer.root.findAllByType(Link)
      .find((link) => link.props.to === '/merchant-dashboard');
    assert.ok(dashboardLink);
  } finally {
    await unmountApp(renderer);
  }
});

test('unknown routes show not found to authenticated users and keep auth and PIN redirects', async () => {
  let renderer;
  try {
    renderer = await mountApp('/unknown-page', authenticatedUser);
    assert.match(headingText(renderer), /This page does not exist/);
    const dashboardLink = renderer.root.findAllByType('a')
      .find((link) => link.props.href === '/dashboard');
    assert.ok(dashboardLink);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/unknown-page', null);
    assert.match(headingText(renderer), /Login to Zim Pay/);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/unknown-page', { full_name: 'Test User', pin_set: false });
    assert.match(headingText(renderer), /Set your 4-digit PIN/);
  } finally {
    await unmountApp(renderer);
  }
});

test('valid static merchant routes and the explicit PIN setup route remain reachable', async () => {
  let renderer;
  try {
    renderer = await mountApp('/merchant/transactions', authenticatedUser);
    assert.match(headingText(renderer), /Merchant transactions/);
    assert.doesNotMatch(headingText(renderer), /not exist|Unsupported merchant action/i);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/set-pin', { full_name: 'Test User', pin_set: false });
    assert.match(headingText(renderer), /Set your 4-digit PIN/);
  } finally {
    await unmountApp(renderer);
  }
});
