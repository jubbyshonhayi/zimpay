import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let vite;
let NotificationProvider;
let useNotification;
let alertDurations;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [react()],
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  });
  ({
    NotificationProvider,
    useNotification,
  } = await vite.ssrLoadModule('/src/context/NotificationContext.jsx'));
  ({ ALERT_DURATIONS: alertDurations } = await vite.ssrLoadModule('/src/components/Alert.jsx'));
});

after(async () => {
  await vite?.close();
});

function Harness() {
  const { notify } = useNotification();
  const location = useLocation();
  const navigate = useNavigate();
  const transientMessages = ['Transient 1', 'Transient 2', 'Transient 3', 'Transient 4', 'Transient 5'];

  return React.createElement(
    React.Fragment,
    null,
    React.createElement('p', { className: 'current-route' }, location.pathname),
    React.createElement('button', { onClick: () => notify('A success message', { type: 'success' }) }, 'Success'),
    React.createElement('button', { onClick: () => notify('An info message', { type: 'info' }) }, 'Info'),
    React.createElement('button', { onClick: () => notify('A warning message', { type: 'warning' }) }, 'Warning'),
    React.createElement('button', { onClick: () => notify('An error message', { type: 'error' }) }, 'Error'),
    React.createElement('button', { onClick: () => notify('A persistent message', { type: 'error', persistent: true }) }, 'Persistent'),
    React.createElement('button', { onClick: () => notify('First timed message', { type: 'success', duration: 1000 }) }, 'First timer'),
    React.createElement('button', { onClick: () => notify('Second timed message', { type: 'info', duration: 2000 }) }, 'Second timer'),
    ...transientMessages.map((message) => React.createElement(
      'button',
      {
        key: message,
        onClick: () => notify(message, {
          type: 'info',
          duration: message === 'Transient 1' ? 1000 : 2000,
        }),
      },
      message
    )),
    React.createElement('button', { onClick: () => navigate('/next') }, 'Next route'),
    React.createElement(
      Routes,
      null,
      React.createElement(Route, { path: '/', element: React.createElement('h1', null, 'Home') }),
      React.createElement(Route, { path: '/next', element: React.createElement('h1', null, 'Next') })
    )
  );
}

async function mountHarness() {
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(
      MemoryRouter,
      { initialEntries: ['/'] },
      React.createElement(
        NotificationProvider,
        null,
        React.createElement(Harness)
      )
    ));
  });
  return renderer;
}

function alerts(renderer) {
  return renderer.root.findAll((node) => (
    typeof node.props.className === 'string' &&
    node.props.className.split(' ').includes('alert')
  ));
}

function text(node) {
  return node.children.map((child) => (
    typeof child === 'string' ? child : text(child)
  )).join('');
}

async function click(renderer, label) {
  const button = renderer.root.findAllByType('button')
    .find((node) => text(node) === label);
  assert.ok(button, `Expected button "${label}"`);
  await act(async () => button.props.onClick());
}

test('notification consumers require the provider', () => {
  function Consumer() {
    useNotification();
    return null;
  }

  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    assert.throws(
      () => create(React.createElement(Consumer)),
      /useNotification must be used within a NotificationProvider/
    );
  } finally {
    console.error = originalConsoleError;
  }
});

test('notify renders a notification that remains visible across route navigation', async () => {
  let renderer;
  try {
    renderer = await mountHarness();
    await click(renderer, 'Success');
    assert.match(alerts(renderer).map(text).join(' '), /A success message/);

    await click(renderer, 'Next route');

    assert.equal(text(renderer.root.findByProps({ className: 'current-route' })), '/next');
    assert.match(alerts(renderer).map(text).join(' '), /A success message/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('provider applies configured durations for every notification type', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    renderer = await mountHarness();
    const messages = {
      success: 'A success message',
      info: 'An info message',
      warning: 'A warning message',
      error: 'An error message',
    };
    for (const [type, duration] of Object.entries(alertDurations)) {
      await click(renderer, type[0].toUpperCase() + type.slice(1));
      assert.match(alerts(renderer).map(text).join(' '), new RegExp(messages[type]));
      await act(async () => t.mock.timers.tick(duration));
      assert.doesNotMatch(alerts(renderer).map(text).join(' '), new RegExp(messages[type]));
    }
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('persistent notifications remain until manually dismissed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    renderer = await mountHarness();
    await click(renderer, 'Persistent');
    await act(async () => t.mock.timers.tick(30000));
    const persistent = alerts(renderer).find((node) => /A persistent message/.test(text(node)));
    assert.ok(persistent);
    await act(async () => persistent.findByProps({ 'aria-label': 'Dismiss notification' }).props.onClick());
    assert.doesNotMatch(alerts(renderer).map(text).join(' '), /A persistent message/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('notifications have independent timers and dismissal handlers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    renderer = await mountHarness();
    await click(renderer, 'First timer');
    await click(renderer, 'Second timer');
    const first = alerts(renderer).find((node) => /First timed message/.test(text(node)));
    await act(async () => first.findByProps({ 'aria-label': 'Dismiss notification' }).props.onClick());
    assert.doesNotMatch(alerts(renderer).map(text).join(' '), /First timed message/);
    assert.match(alerts(renderer).map(text).join(' '), /Second timed message/);

    await act(async () => t.mock.timers.tick(1999));
    assert.match(alerts(renderer).map(text).join(' '), /Second timed message/);
    await act(async () => t.mock.timers.tick(1));
    assert.doesNotMatch(alerts(renderer).map(text).join(' '), /Second timed message/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('persistent notifications survive transient overflow without being discarded', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    renderer = await mountHarness();
    await click(renderer, 'Persistent');
    await click(renderer, 'Transient 1');
    await click(renderer, 'Transient 2');
    await click(renderer, 'Transient 3');
    await click(renderer, 'Transient 4');

    const displayed = alerts(renderer).map(text).join(' ');
    assert.equal(alerts(renderer).length, 4);
    assert.match(displayed, /A persistent message/);
    assert.doesNotMatch(displayed, /Transient 1/);
    assert.match(displayed, /Transient 2/);
    assert.match(displayed, /Transient 4/);

    const transient = alerts(renderer).find((node) => /Transient 2/.test(text(node)));
    await act(async () => transient.findByProps({ 'aria-label': 'Dismiss notification' }).props.onClick());
    assert.match(alerts(renderer).map(text).join(' '), /A persistent message/);
    assert.match(alerts(renderer).map(text).join(' '), /Transient 4/);

    await act(async () => t.mock.timers.tick(10000));
    assert.equal(alerts(renderer).length, 1);
    assert.match(alerts(renderer).map(text).join(' '), /A persistent message/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('multiple persistent notifications are never silently discarded', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    renderer = await mountHarness();
    for (let index = 0; index < 6; index += 1) {
      await click(renderer, 'Persistent');
    }
    await click(renderer, 'Transient 5');

    assert.equal(alerts(renderer).length, 6);
    assert.doesNotMatch(alerts(renderer).map(text).join(' '), /Transient 5/);
    await act(async () => t.mock.timers.tick(30000));
    assert.equal(alerts(renderer).length, 6);

    await act(async () => alerts(renderer)[0].findByProps({ 'aria-label': 'Dismiss notification' }).props.onClick());
    assert.equal(alerts(renderer).length, 5);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('transient overflow keeps the newest four and clears overflowed timers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    renderer = await mountHarness();
    for (let index = 1; index <= 5; index += 1) {
      await click(renderer, `Transient ${index}`);
    }

    const displayed = alerts(renderer).map(text).join(' ');
    assert.equal(alerts(renderer).length, 4);
    assert.doesNotMatch(displayed, /Transient 1/);
    for (let index = 2; index <= 5; index += 1) {
      assert.match(displayed, new RegExp(`Transient ${index}`));
    }

    await act(async () => t.mock.timers.tick(1000));
    assert.equal(alerts(renderer).length, 4);
    await act(async () => t.mock.timers.tick(999));
    assert.equal(alerts(renderer).length, 4);
    await act(async () => t.mock.timers.tick(1));
    assert.equal(alerts(renderer).length, 0);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});
