import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Link, MemoryRouter } from 'react-router-dom';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const apiModuleId = '\0zim-pay-test-api';
const apiModule = `
const record = (name, value, ...args) => {
  globalThis.__zimPayApiCalls.push({ name, args });
  const failure = globalThis.__zimPayApiFailures?.[name];
  if (failure) {
    return Promise.reject(
      typeof failure === 'object' ? failure : new Error(failure)
    );
  }
  if (Object.prototype.hasOwnProperty.call(globalThis.__zimPayApiResponses || {}, name)) {
    return Promise.resolve(globalThis.__zimPayApiResponses[name]);
  }
  return Promise.resolve(value);
};
const user = { full_name: 'Test User', display_name: 'Test User', phone_number: '+263771234567', pin_set: true };
const wallets = {
  usd_wallet: { balance: '100.00' },
  zwl_wallet: { balance: '100.00' },
};
const merchant = {
  merchant_id: 'M123',
  business_name: 'Test Shop',
  is_active: true,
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

export const authLogin = () => record('authLogin', {
  data: { success: true, data: { token: 'test-token', user } },
});
export const authRegister = () => record('authRegister', {
  data: { success: true, data: { token: 'test-token', user } },
});
export const fetchCurrentUser = () => record('fetchCurrentUser', { data: { data: { user } } });
export const getUserWallets = () => record('getUserWallets', { data: { data: wallets } });
export const getTransactions = (...args) => record('getTransactions', { data: { data: [] } }, ...args);
export const lookupUser = () => record('lookupUser', { data: { data: { user } } });
export const sendMoney = (...args) => record('sendMoney', success, ...args);
export const reconcileSendMoney = (...args) => record('reconcileSendMoney', {
  data: { data: { status: 'cancelled' } },
}, ...args);
export const lookupMerchant = () => record('lookupMerchant', { data: { data: { merchant } } });
export const payMerchant = (...args) => record('payMerchant', success, ...args);
export const setTransactionPin = (...args) => record('setTransactionPin', { data: { success: true } }, ...args);
export const changeTransactionPin = (...args) => record('changeTransactionPin', { data: { success: true } }, ...args);
export const createLinkedAccount = (...args) => record('createLinkedAccount', { data: { success: true } }, ...args);
export const deleteLinkedAccount = (...args) => record('deleteLinkedAccount', { data: { success: true } }, ...args);
export const updateLinkedAccount = (...args) => record('updateLinkedAccount', { data: { success: true } }, ...args);
export const getMerchantSettings = () => record('getMerchantSettings', { data: { data: merchant } });
export const updateMerchant = (...args) => record('updateMerchant', {
  data: { data: { ...merchant, ...(args[0] || {}) } },
}, ...args);
export const createMerchant = (...args) => record('createMerchant', { data: { success: true } }, ...args);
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
let NotificationProvider;
let getMerchantActionDefinition;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [
      react(),
      {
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
      },
    ],
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  });

  ({ default: App } = await vite.ssrLoadModule('/src/App.jsx'));
  ({ AuthProvider } = await vite.ssrLoadModule('/src/context/AuthContext.jsx'));
  ({ NotificationProvider } = await vite.ssrLoadModule('/src/context/NotificationContext.jsx'));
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

async function mountApp(path, user, apiResponses = {}, sessionStorageEntries = {}) {
  const localStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  for (const [key, value] of Object.entries(sessionStorageEntries)) {
    sessionStorage.setItem(key, value);
  }
  if (user) {
    localStorage.setItem('zimPayUser', JSON.stringify(user));
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStorage,
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { sessionStorage, confirm: () => true },
  });
  globalThis.__zimPayApiCalls = [];
  globalThis.__zimPayApiFailures = {};
  globalThis.__zimPayApiResponses = apiResponses;

  let renderer;
  await act(async () => {
    renderer = create(
      React.createElement(
        MemoryRouter,
        { initialEntries: [path] },
      React.createElement(
        NotificationProvider,
        null,
        React.createElement(AuthProvider, null, React.createElement(App))
      )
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
  delete globalThis.__zimPayApiFailures;
  delete globalThis.__zimPayApiResponses;
}

function nodeText(node) {
  return node.children.map((child) => (
    typeof child === 'string' ? child : nodeText(child)
  )).join('');
}

function headingText(renderer) {
  return renderer.root.findAllByType('h1').map(nodeText).join(' ');
}

function notificationText(renderer) {
  const region = renderer.root.findAll((node) => node.props.role === 'region' && node.props['aria-label'] === 'Notifications')[0];
  return region ? nodeText(region) : '';
}

async function clickButton(renderer, label) {
  const button = renderer.root.findAllByType('button')
    .find((node) => nodeText(node).trim() === label);
  assert.ok(button, `Expected button "${label}"`);
  await act(async () => button.props.onClick());
}

async function changeInput(input, value) {
  await act(async () => input.props.onChange({
    target: { value, name: input.props.name },
  }));
}

function inlineAlertText(renderer) {
  return renderer.root.findAll((node) => (
    typeof node.props.className === 'string' &&
    node.props.className.split(' ').includes('alert')
  )).map(nodeText).join(' ');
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
      assert.match(inlineAlertText(renderer), new RegExp(definition.success));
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

test('navigation menu exposes its expanded state and closes on demand', async () => {
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser);
    const menuButton = renderer.root.findByProps({ className: 'nav-menu-toggle secondary-button' });
    assert.equal(menuButton.props['aria-expanded'], false);
    assert.equal(renderer.root.findByProps({ className: 'nav-context' }).children.join(''), 'Personal');

    await clickButton(renderer, 'Menu');
    assert.equal(renderer.root.findByProps({ className: 'nav-menu-toggle secondary-button' }).props['aria-expanded'], true);
    assert.ok(renderer.root.findByProps({ id: 'primary-navigation' }).props.className.includes('is-open'));
    assert.equal(
      renderer.root.findAllByType('a').find((link) => (
        link.props.href === '/dashboard' && link.props.className?.includes('nav-link')
      )).props['aria-current'],
      'page',
    );

    await clickButton(renderer, 'Close menu');
    assert.equal(renderer.root.findByProps({ className: 'nav-menu-toggle secondary-button' }).props['aria-expanded'], false);
  } finally {
    await unmountApp(renderer);
  }
});

test('login and registration show global success feedback only after confirmed API success', async () => {
  let renderer;
  try {
    renderer = await mountApp('/login', null);
    const inputs = renderer.root.findAllByType('input');
    await changeInput(inputs[0], '+263771234567');
    await changeInput(inputs[1], 'Password123!');
    globalThis.__zimPayApiFailures.authLogin = 'Sign-in failed';
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    assert.match(inlineAlertText(renderer), /Sign-in failed/);
    assert.doesNotMatch(notificationText(renderer), /Welcome back/);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/login', null);
    const inputs = renderer.root.findAllByType('input');
    await changeInput(inputs[0], '+263771234567');
    await changeInput(inputs[1], 'Password123!');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    assert.match(headingText(renderer), /Welcome, Test User/);
    assert.match(notificationText(renderer), /Welcome back\. You are signed in\./);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/register', null);
    const values = {
      fullName: 'Test User',
      phoneNumber: '+263771234567',
      password: 'Password123!',
      confirmPassword: 'Password123!',
    };
    for (const [name, value] of Object.entries(values)) {
      const input = renderer.root.findAllByType('input').find((node) => node.props.name === name);
      await changeInput(input, value);
    }
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    assert.match(headingText(renderer), /Welcome, Test User/, `Registration result: ${inlineAlertText(renderer)}; calls: ${JSON.stringify(globalThis.__zimPayApiCalls)}`);
    assert.match(notificationText(renderer), /Account created successfully/);
  } finally {
    await unmountApp(renderer);
  }
});

test('logout confirmation remains visible on the login route', async () => {
  let renderer;
  try {
    renderer = await mountApp('/dashboard', authenticatedUser);
    await clickButton(renderer, 'Logout');
    assert.match(headingText(renderer), /Login to Zim Pay/);
    assert.match(notificationText(renderer), /You have been signed out/);
  } finally {
    await unmountApp(renderer);
  }
});

test('editing a login field clears its obsolete client-validation message', async () => {
  let renderer;
  try {
    renderer = await mountApp('/login', null);
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
    });
    assert.match(inlineAlertText(renderer), /Phone number and password are required/);
    await changeInput(renderer.root.findAllByType('input')[0], '+263771234567');
    assert.doesNotMatch(inlineAlertText(renderer), /Phone number and password are required/);
  } finally {
    await unmountApp(renderer);
  }
});

test('PIN setup and PIN changes show confirmation only after successful API responses', async () => {
  let renderer;
  try {
    renderer = await mountApp('/set-pin', { full_name: 'Test User', pin_set: false });
    const inputs = renderer.root.findAllByType('input');
    await changeInput(inputs[0], '1234');
    await changeInput(inputs[1], '1234');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    assert.match(inlineAlertText(renderer), /Your PIN was set successfully/);
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'setTransactionPin').length, 1);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/change-pin', authenticatedUser);
    const inputs = renderer.root.findAllByType('input');
    await changeInput(inputs[0], '1234');
    await changeInput(inputs[1], '5678');
    await changeInput(inputs[2], '5678');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    assert.match(notificationText(renderer), /Your PIN has been updated/);
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'changeTransactionPin').length, 1);
  } finally {
    await unmountApp(renderer);
  }
});

test('personal transfers and merchant payments confirm only completed API operations', async () => {
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser);
    await changeInput(renderer.root.findByProps({ name: 'receiver_phone' }), '+263771234567');
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '10');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    assert.ok(renderer.root.findByProps({ role: 'dialog' }));
    const pinInput = renderer.root.findAllByType('input').find((node) => node.props.type === 'password');
    await changeInput(pinInput, '1234');
    await clickButton(renderer, 'Confirm PIN');
    await act(async () => flushRender());
    assert.match(inlineAlertText(renderer), /payment sent successfully/);
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'sendMoney').length, 1);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/send', authenticatedUser);
    await changeInput(renderer.root.findByProps({ name: 'receiver_phone' }), '+263771234567');
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '10');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    const pinInput = renderer.root.findAllByType('input').find((node) => node.props.type === 'password');
    await changeInput(pinInput, '1234');
    globalThis.__zimPayApiFailures.sendMoney = 'Transfer could not be completed';
    await clickButton(renderer, 'Confirm PIN');
    await act(async () => flushRender());
    assert.match(inlineAlertText(renderer), /Transfer could not be completed/);
    assert.doesNotMatch(inlineAlertText(renderer), /payment sent successfully/);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/pay-merchant', authenticatedUser);
    const merchantInput = renderer.root.findAllByType('input')
      .find((node) => node.props.name === 'merchant_id');
    const amountInput = renderer.root.findAllByType('input')
      .find((node) => node.props.name === 'amount');
    assert.ok(merchantInput, `Pay merchant page did not render merchant ID input: ${headingText(renderer)}`);
    assert.ok(amountInput, `Pay merchant page did not render amount input: ${headingText(renderer)}`);
    await changeInput(merchantInput, 'M123');
    await changeInput(amountInput, '10');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    const pinInput = renderer.root.findAllByType('input').find((node) => node.props.type === 'password');
    await changeInput(pinInput, '1234');
    await clickButton(renderer, 'Confirm PIN');
    await act(async () => flushRender());
    assert.match(inlineAlertText(renderer), /Payment successful/);
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'payMerchant').length, 1);
  } finally {
    await unmountApp(renderer);
  }
});

test('personal transfer submits the exact decimal string and displays backend insufficient-balance errors', async () => {
  const zeroBalanceWallets = {
    data: {
      data: {
        usd_wallet: { balance: '0.00' },
        zwl_wallet: { balance: '0.00' },
      },
    },
  };
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {
      getUserWallets: zeroBalanceWallets,
    });
    await changeInput(
      renderer.root.findByProps({ name: 'receiver_phone' }),
      '+263771234567',
    );
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '12.34');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    await changeInput(
      renderer.root.findAllByType('input').find((input) => input.props.type === 'password'),
      '1234',
    );
    globalThis.__zimPayApiFailures.sendMoney = 'Insufficient balance. Available: 0.00 USD';
    await clickButton(renderer, 'Confirm PIN');
    await act(async () => flushRender());

    const sendCall = globalThis.__zimPayApiCalls.find(({ name }) => name === 'sendMoney');
    assert.ok(sendCall);
    assert.equal(sendCall.args[0].amount, '12.34');
    assert.match(inlineAlertText(renderer), /Insufficient balance\. Available: 0\.00 USD/);
    assert.doesNotMatch(inlineAlertText(renderer), /greater than zero/i);
  } finally {
    await unmountApp(renderer);
  }
});

test('a prior numeric fingerprint without saved details can only be resolved through reconciliation', async () => {
  const key = 'existing-send-key';
  const fingerprint = createHash('sha256')
    .update('{"amount":12.34,"currency":"USD","receiver_phone":"+263771234567"}')
    .digest('hex');
  const pendingOperation = JSON.stringify({
    version: 1,
    operation: 'personal-send',
    key,
    state: 'uncertain',
    fingerprint,
    previouslyUncertain: true,
  });
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {}, {
      zimPayUnresolvedIdempotencyOperation: pendingOperation,
    });
    assert.match(inlineAlertText(renderer), /original transfer details were not saved/i);
    assert.equal(renderer.root.findAllByType('button').some((button) => nodeText(button).includes('Resume pending transfer')), false);
    await clickButton(renderer, 'Check and resolve previous operation');

    const reconcileCall = globalThis.__zimPayApiCalls.find(({ name }) => name === 'reconcileSendMoney');
    assert.equal(reconcileCall.args[0], key);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'sendMoney'), false);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'lookupUser'), false);
    assert.equal(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'), null);
  } finally {
    await unmountApp(renderer);
  }
});

test('fingerprint-less legacy transfers require reconciliation and never accept newly entered details', async () => {
  const key = 'unverified-legacy-send-key';
  const pendingOperation = JSON.stringify({
    version: 1,
    operation: 'personal-send',
    key,
    state: 'uncertain',
    fingerprint: null,
    previouslyUncertain: true,
  });
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {}, {
      zimPayUnresolvedIdempotencyOperation: pendingOperation,
    });
    assert.equal(renderer.root.findByProps({ name: 'receiver_phone' }).props.value, '');
    assert.equal(renderer.root.findByProps({ name: 'amount' }).props.value, '');
    assert.match(inlineAlertText(renderer), /original transfer details were not saved/i);
    assert.equal(renderer.root.findAllByType('button').some((button) => nodeText(button).includes('Resume pending transfer')), false);
    assert.equal(renderer.root.findByProps({ name: 'receiver_phone' }).props.disabled, true);
    assert.equal(renderer.root.findByProps({ name: 'amount' }).props.disabled, true);
    globalThis.__zimPayApiFailures.reconcileSendMoney = {
      status: 409,
      message: 'Transfer status cannot be confirmed yet.',
    };
    await clickButton(renderer, 'Check and resolve previous operation');
    assert.match(inlineAlertText(renderer), /Transfer status cannot be confirmed yet/);
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });

    assert.match(inlineAlertText(renderer), /cannot safely be resumed/i);
    assert.equal(renderer.root.findAll((node) => node.props.role === 'dialog').length, 0);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'sendMoney'), false);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'lookupUser'), false);
    const reconcileCall = globalThis.__zimPayApiCalls.find(({ name }) => name === 'reconcileSendMoney');
    assert.equal(reconcileCall.args[0], key);
    const saved = JSON.parse(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'));
    assert.equal(saved.key, key);
    assert.equal(saved.fingerprint, null);
  } finally {
    await unmountApp(renderer);
  }
});

test('legacy transfer without saved details requires reconciliation even if it has a fingerprint', async () => {
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {}, {
      zimPayUnresolvedIdempotencyOperation: JSON.stringify({
        version: 1,
        operation: 'personal-send',
        key: 'fingerprinted-no-details-key',
        state: 'uncertain',
        fingerprint: 'a'.repeat(64),
      }),
    });
    assert.match(inlineAlertText(renderer), /original transfer details were not saved/i);
    assert.equal(renderer.root.findAllByType('button').some((button) => nodeText(button).includes('Resume pending transfer')), false);
    await clickButton(renderer, 'Check and resolve previous operation');
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'sendMoney'), false);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'lookupUser'), false);
  } finally {
    await unmountApp(renderer);
  }
});

test('resuming a recoverable transfer restores details, refreshes the recipient, and reuses its key', async () => {
  const key = 'automatically-restored-send-key';
  const exactAmount = '1234567890123.45';
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({
      amount: Number(exactAmount),
      currency: 'USD',
      receiver_phone: '+263771234567',
    }))
    .digest('hex');
  const pendingOperation = JSON.stringify({
    version: 1,
    operation: 'personal-send',
    key,
    state: 'uncertain',
    fingerprint,
    details: {
      receiver_phone: '+263771234567',
      canonical_receiver_phone: '+263771234567',
      amount: exactAmount,
      currency: 'USD',
    },
    previouslyUncertain: true,
  });
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {}, {
      zimPayUnresolvedIdempotencyOperation: pendingOperation,
    });
    await clickButton(renderer, 'Resume pending transfer');

    assert.equal(renderer.root.findByProps({ name: 'receiver_phone' }).props.value, '+263771234567');
    assert.equal(renderer.root.findByProps({ name: 'amount' }).props.value, exactAmount);
    assert.equal(renderer.root.findByProps({ role: 'dialog' }).props['aria-modal'], 'true');
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'lookupUser').length, 1);
    await changeInput(
      renderer.root.findAllByType('input').find((input) => input.props.type === 'password'),
      '1234',
    );
    await clickButton(renderer, 'Confirm PIN');
    await act(async () => flushRender());

    const sendCall = globalThis.__zimPayApiCalls.find(({ name }) => name === 'sendMoney');
    assert.ok(sendCall);
    assert.equal(sendCall.args[0].amount, exactAmount);
    assert.equal(sendCall.args[1], key);
    assert.match(inlineAlertText(renderer), /payment sent successfully/);
  } finally {
    await unmountApp(renderer);
  }
});

test('prepared transfer can be cancelled locally before dispatch', async () => {
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser);
    await changeInput(renderer.root.findByProps({ name: 'receiver_phone' }), '+263771234567');
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '12.34');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });

    assert.equal(renderer.root.findByProps({ role: 'dialog' }).props['aria-modal'], 'true');
    assert.ok(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'));
    await clickButton(renderer, 'Cancel prepared transfer');

    assert.equal(renderer.root.findAll((node) => node.props.role === 'dialog').length, 0);
    assert.equal(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'), null);
    assert.match(inlineAlertText(renderer), /Prepared transfer cancelled/);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'sendMoney'), false);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'reconcileSendMoney'), false);
  } finally {
    await unmountApp(renderer);
  }
});

test('fingerprint-less legacy key is retired only after backend cancellation and the next transfer gets a fresh key', async () => {
  const key = 'reconciled-send-key';
  const pendingOperation = JSON.stringify({
    version: 1,
    operation: 'personal-send',
    key,
    state: 'uncertain',
    fingerprint: null,
    previouslyUncertain: true,
  });
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {}, {
      zimPayUnresolvedIdempotencyOperation: pendingOperation,
    });
    await clickButton(renderer, 'Check and resolve previous operation');

    const reconcileCall = globalThis.__zimPayApiCalls.find(({ name }) => name === 'reconcileSendMoney');
    assert.ok(reconcileCall);
    assert.equal(reconcileCall.args[0], key);
    assert.equal(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'), null);
    assert.match(inlineAlertText(renderer), /backend confirmed no transfer was recorded/i);
    assert.equal(renderer.root.findAllByType('form').length, 1);
    await changeInput(renderer.root.findByProps({ name: 'receiver_phone' }), '+263771234567');
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '7.50');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    const newOperation = JSON.parse(
      globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'),
    );
    assert.notEqual(newOperation.key, key);
    assert.equal(newOperation.state, 'awaiting_pin');
  } finally {
    await unmountApp(renderer);
  }
});

test('failed reconciliation keeps an uncertain transfer locked', async () => {
  const pendingOperation = JSON.stringify({
    version: 1,
    operation: 'personal-send',
    key: 'status-unavailable-key',
    state: 'uncertain',
    fingerprint: null,
    previouslyUncertain: true,
  });
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {}, {
      zimPayUnresolvedIdempotencyOperation: pendingOperation,
    });
    globalThis.__zimPayApiFailures.reconcileSendMoney = 'Status service unavailable';
    await clickButton(renderer, 'Check and resolve previous operation');

    assert.match(inlineAlertText(renderer), /Status service unavailable/);
    const saved = JSON.parse(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'));
    assert.equal(saved.key, 'status-unavailable-key');
    assert.equal(saved.fingerprint, null);
    assert.equal(
      renderer.root.findAllByType('button').find((button) => nodeText(button).includes('Send USD')).props.disabled,
      true,
    );
  } finally {
    await unmountApp(renderer);
  }
});

test('known rejected transfer can be discarded without retaining or reusing its key', async () => {
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser);
    await changeInput(renderer.root.findByProps({ name: 'receiver_phone' }), '+263771234567');
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '12.34');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    const prepared = JSON.parse(
      globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation')
    );
    await changeInput(
      renderer.root.findAllByType('input').find((input) => input.props.type === 'password'),
      '1234',
    );
    globalThis.__zimPayApiFailures.sendMoney = {
      status: 400,
      message: 'Insufficient balance. Available: 0.00 USD',
    };
    await clickButton(renderer, 'Confirm PIN');
    await act(async () => flushRender());

    assert.match(inlineAlertText(renderer), /Insufficient balance/);
    assert.equal(
      JSON.parse(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation')).state,
      'rejected',
    );
    await clickButton(renderer, 'Cancel');
    await clickButton(renderer, 'Discard rejected transfer');
    assert.equal(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'), null);
    assert.equal(
      renderer.root.findAllByType('button').find((button) => nodeText(button).includes('Send USD')).props.disabled,
      false,
    );
    assert.equal(prepared.key, globalThis.__zimPayApiCalls.find(({ name }) => name === 'sendMoney').args[1]);
    await changeInput(renderer.root.findByProps({ name: 'receiver_phone' }), '+263771234567');
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '9.00');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    const newPrepared = JSON.parse(
      globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation')
    );
    assert.notEqual(newPrepared.key, prepared.key);
  } finally {
    await unmountApp(renderer);
  }
});

test('reconciliation reports completed transfers instead of presenting cancellation', async () => {
  const pendingOperation = JSON.stringify({
    version: 1,
    operation: 'personal-send',
    key: 'already-completed-key',
    state: 'uncertain',
    fingerprint: 'c'.repeat(64),
    details: {
      receiver_phone: '+263771234567',
      amount: '12.34',
      currency: 'USD',
    },
    previouslyUncertain: true,
  });
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {
      reconcileSendMoney: {
        data: {
          data: {
            status: 'completed',
            reference: 'TXN-COMPLETE-1',
            transaction: {
              amount: '12.34',
              currency: 'USD',
              counterparty_name: 'Jamie',
            },
          },
        },
      },
    }, {
      zimPayUnresolvedIdempotencyOperation: pendingOperation,
    });
    await clickButton(renderer, 'Check status & cancel if not processed');

    assert.match(inlineAlertText(renderer), /12\.34 USD to Jamie already completed/);
    assert.match(inlineAlertText(renderer), /TXN-COMPLETE-1/);
    assert.equal(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'), null);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'sendMoney'), false);
  } finally {
    await unmountApp(renderer);
  }
});

test('reconciliation displays the recorded rejected transaction outcome', async () => {
  const pendingOperation = JSON.stringify({
    version: 1,
    operation: 'personal-send',
    key: 'rejected-transaction-key',
    state: 'uncertain',
    fingerprint: 'd'.repeat(64),
    details: {
      receiver_phone: '+263771234567',
      amount: '12.34',
      currency: 'USD',
    },
    previouslyUncertain: true,
  });
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser, {
      reconcileSendMoney: {
        data: {
          data: {
            status: 'rejected',
            reference: 'TXN-REJECTED-1',
            transaction: {
              amount: '12.34',
              currency: 'USD',
              status: 'FAILED',
            },
          },
        },
      },
    }, {
      zimPayUnresolvedIdempotencyOperation: pendingOperation,
    });
    await clickButton(renderer, 'Check status & cancel if not processed');

    assert.match(inlineAlertText(renderer), /12\.34 USD transfer has recorded status FAILED/);
    assert.match(inlineAlertText(renderer), /TXN-REJECTED-1/);
    assert.doesNotMatch(inlineAlertText(renderer), /safely cancelled/i);
    assert.equal(globalThis.window.sessionStorage.getItem('zimPayUnresolvedIdempotencyOperation'), null);
  } finally {
    await unmountApp(renderer);
  }
});

test('PIN modal does not submit before a complete PIN is entered', async () => {
  let renderer;
  try {
    renderer = await mountApp('/send', authenticatedUser);
    await changeInput(renderer.root.findByProps({ name: 'receiver_phone' }), '+263771234567');
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '12.34');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    await changeInput(
      renderer.root.findAllByType('input').find((input) => input.props.type === 'password'),
      '123',
    );

    const confirmButton = renderer.root.findAllByType('button')
      .find((button) => nodeText(button).trim() === 'Confirm PIN');
    assert.equal(confirmButton.props.disabled, true);
    assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'sendMoney'), false);
  } finally {
    await unmountApp(renderer);
  }
});

test('network failures keep the same key for retries and duplicate PIN confirmation dispatches once', async () => {
  let renderer;
  let resolveSend;
  try {
    renderer = await mountApp('/send', authenticatedUser);
    await changeInput(renderer.root.findByProps({ name: 'receiver_phone' }), '+263771234567');
    await changeInput(renderer.root.findByProps({ name: 'amount' }), '12.34');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    await changeInput(
      renderer.root.findAllByType('input').find((input) => input.props.type === 'password'),
      '1234',
    );
    globalThis.__zimPayApiFailures.sendMoney = 'Network unavailable';
    await clickButton(renderer, 'Confirm PIN');
    await act(async () => flushRender());
    const firstCall = globalThis.__zimPayApiCalls.find(({ name }) => name === 'sendMoney');
    assert.ok(firstCall);
    assert.match(inlineAlertText(renderer), /Network unavailable/);

    delete globalThis.__zimPayApiFailures.sendMoney;
    globalThis.__zimPayApiResponses.sendMoney = new Promise((resolve) => {
      resolveSend = resolve;
    });
    const confirmButton = renderer.root.findAllByType('button')
      .find((button) => nodeText(button).trim() === 'Confirm PIN');
    await act(async () => {
      confirmButton.props.onClick();
      confirmButton.props.onClick();
      await flushRender();
    });
    const sendCalls = globalThis.__zimPayApiCalls.filter(({ name }) => name === 'sendMoney');
    assert.equal(sendCalls.length, 2);
    assert.equal(sendCalls[1].args[1], firstCall.args[1]);
    assert.equal(sendCalls[1].args[0].amount, '12.34');

    resolveSend({ data: { data: { reference: 'RETRIED-REFERENCE' } } });
    await act(async () => flushRender());
    assert.match(inlineAlertText(renderer), /payment sent successfully/);
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'sendMoney').length, 2);
  } finally {
    if (resolveSend) resolveSend({ data: { data: { reference: 'CLEANUP' } } });
    await unmountApp(renderer);
  }
});

test('personal transfer rejects empty, zero, negative, and malformed amounts before lookup', async () => {
  const cases = [
    { amount: '', message: 'Enter an amount.' },
    { amount: '0.00', message: 'Amount must be greater than zero.' },
    { amount: '-1.00', message: 'valid positive amount' },
    { amount: '1.234', message: 'valid positive amount' },
    { amount: 'NaN', message: 'valid positive amount' },
  ];

  for (const { amount, message } of cases) {
    let renderer;
    try {
      renderer = await mountApp('/send', authenticatedUser);
      await changeInput(
        renderer.root.findByProps({ name: 'receiver_phone' }),
        '+263771234567',
      );
      await changeInput(renderer.root.findByProps({ name: 'amount' }), amount);
      await act(async () => {
        await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
        await flushRender();
      });

      assert.match(inlineAlertText(renderer), new RegExp(message, 'i'));
      assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'lookupUser'), false);
      assert.equal(globalThis.__zimPayApiCalls.some(({ name }) => name === 'sendMoney'), false);
    } finally {
      await unmountApp(renderer);
    }
  }
});

test('linked-account and merchant settings actions surface global confirmations', async () => {
  let renderer;
  try {
    renderer = await mountApp('/linked-accounts', authenticatedUser);
    const nameInput = renderer.root.findAllByType('input').find((node) => node.props.name === 'accountName');
    const identifierInput = renderer.root.findAllByType('input').find((node) => node.props.name === 'accountIdentifier');
    await changeInput(nameInput, 'My account');
    await changeInput(identifierInput, '+263771234567');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    assert.match(notificationText(renderer), /ECOCASH account linked successfully/, `Linked account result: ${inlineAlertText(renderer)}; calls: ${JSON.stringify(globalThis.__zimPayApiCalls)}`);
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'createLinkedAccount').length, 1);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/linked-accounts', authenticatedUser);
    await clickButton(renderer, 'Unlink');
    await act(async () => flushRender());
    assert.match(notificationText(renderer), /Account unlinked successfully/);
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'deleteLinkedAccount').length, 1);
  } finally {
    await unmountApp(renderer);
  }

  try {
    renderer = await mountApp('/merchant/settings', authenticatedUser);
    await flushRender();
    const businessName = renderer.root.findByProps({ id: 'merchant-business-name' });
    await changeInput(businessName, 'Updated Shop');
    await act(async () => {
      await renderer.root.findByType('form').props.onSubmit({ preventDefault() {} });
      await flushRender();
    });
    assert.match(notificationText(renderer), /Merchant settings saved/);
    await clickButton(renderer, 'Pause incoming payments');
    await act(async () => flushRender());
    assert.match(notificationText(renderer), /Incoming payments are paused/);
    await clickButton(renderer, 'Activate business');
    await act(async () => flushRender());
    assert.match(notificationText(renderer), /Incoming payments are active/);
    assert.equal(globalThis.__zimPayApiCalls.filter(({ name }) => name === 'updateMerchant').length, 3);
  } finally {
    await unmountApp(renderer);
  }
});

test('dashboard renders the five most recent transactions from the paginated history response', async () => {
  const transactions = Array.from({ length: 6 }, (_, index) => ({
    id: index + 1,
    reference: `TXN-${index + 1}`,
    transaction_type: 'SEND',
    display_type: 'Sent',
    counterparty_name: `Recipient ${index + 1}`,
    amount: `${index + 1}.00`,
    currency: 'USD',
    status: 'SUCCESS',
    status_display: 'Success',
    created_at: '2026-12-17T10:00:00Z',
  }));
  let renderer;
  try {
    renderer = await mountApp('/dashboard', authenticatedUser, {
      getTransactions: {
        data: {
          data: {
            transactions,
            pagination: { page: 1, limit: 5, total_count: 6, total_pages: 2 },
          },
        },
      },
    });

    const recentRows = renderer.root.findAll((node) => (
      typeof node.props.className === 'string'
      && node.props.className.split(' ').includes('dashboard-transaction')
    ));
    assert.equal(recentRows.length, 5);
    assert.match(nodeText(recentRows[0]), /Recipient 1/);
    assert.doesNotMatch(nodeText(renderer.root), /Recipient 6/);
    assert.deepEqual(
      globalThis.__zimPayApiCalls.find(({ name }) => name === 'getTransactions').args[0],
      { limit: 5 },
    );
  } finally {
    await unmountApp(renderer);
  }
});

test('dashboard shows its empty state for an empty transaction response', async () => {
  let renderer;
  try {
    renderer = await mountApp('/dashboard', authenticatedUser, {
      getTransactions: { data: { data: { transactions: [], pagination: { total_count: 0 } } } },
    });
    assert.match(nodeText(renderer.root), /No transactions yet/);
    assert.equal(renderer.root.findAll((node) => (
      typeof node.props.className === 'string'
      && node.props.className.split(' ').includes('dashboard-transaction')
    )).length, 0);
  } finally {
    await unmountApp(renderer);
  }
});

test('dashboard safely shows its empty state for malformed transaction response data', async () => {
  let renderer;
  try {
    renderer = await mountApp('/dashboard', authenticatedUser, {
      getTransactions: { data: { data: { items: 'not-an-array' } } },
    });
    assert.match(nodeText(renderer.root), /No transactions yet/);
    assert.equal(renderer.root.findAll((node) => (
      typeof node.props.className === 'string'
      && node.props.className.split(' ').includes('dashboard-transaction')
    )).length, 0);
  } finally {
    await unmountApp(renderer);
  }
});
