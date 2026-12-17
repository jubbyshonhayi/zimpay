import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act, create } from 'react-test-renderer';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let vite;
let Alert;
let PendingOperationNotice;
let PinModal;
let alertDurations;

before(async () => {
  vite = await createServer({
    configFile: false,
    plugins: [react()],
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  });
  ({ default: Alert, ALERT_DURATIONS: alertDurations } = await vite.ssrLoadModule('/src/components/Alert.jsx'));
  ({ default: PendingOperationNotice } = await vite.ssrLoadModule('/src/components/PendingOperationNotice.jsx'));
  ({ default: PinModal } = await vite.ssrLoadModule('/src/components/PinModal.jsx'));
});

after(async () => {
  await vite?.close();
});

function hasAlert(renderer) {
  return renderer.root.findAll((node) => (
    typeof node.props.className === 'string' &&
    node.props.className.split(' ').includes('alert')
  )).length > 0;
}

function alertText(renderer) {
  return renderer.root.findAll((node) => (
    typeof node.props.className === 'string' &&
    node.props.className.split(' ').includes('alert')
  )).map((node) => node.children.map((child) => (
    typeof child === 'string' ? child : child.children?.join('') || ''
  )).join('')).join('');
}

test('each notification type stays visible until its configured duration then disappears', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.deepEqual(alertDurations, {
    success: 4000,
    info: 5000,
    warning: 6000,
    error: 8000,
  });

  for (const [type, duration] of Object.entries(alertDurations)) {
    let renderer;
    try {
      await act(async () => {
        renderer = create(React.createElement(Alert, { type }, `${type} notice`));
      });
      assert.equal(hasAlert(renderer), true);

      await act(async () => t.mock.timers.tick(duration - 1));
      assert.equal(hasAlert(renderer), true, `${type} notice must not disappear early`);

      await act(async () => t.mock.timers.tick(1));
      assert.equal(hasAlert(renderer), false, `${type} notice should disappear at its duration`);
    } finally {
      if (renderer) await act(async () => renderer.unmount());
    }
  }
});

test('replacing a notification resets its timer and cancels the previous timer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let dismissCount = 0;
  const makeAlert = (message) => React.createElement(
    Alert,
    { type: 'success', onDismiss: () => { dismissCount += 1; } },
    message
  );
  let renderer;

  try {
    await act(async () => {
      renderer = create(makeAlert('First message'));
    });
    await act(async () => t.mock.timers.tick(3000));
    await act(async () => renderer.update(makeAlert('Replacement message')));

    await act(async () => t.mock.timers.tick(1000));
    assert.equal(hasAlert(renderer), true);
    assert.equal(dismissCount, 0);

    await act(async () => t.mock.timers.tick(2999));
    assert.equal(hasAlert(renderer), true);
    await act(async () => t.mock.timers.tick(1));
    assert.equal(hasAlert(renderer), false);
    assert.equal(dismissCount, 1);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('manual dismissal clears the timer and calls the dismissal handler once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let dismissCount = 0;
  let renderer;

  try {
    await act(async () => {
      renderer = create(React.createElement(
        Alert,
        { type: 'info', onDismiss: () => { dismissCount += 1; } },
        'Dismissible information'
      ));
    });
    const dismissButton = renderer.root.findByProps({ 'aria-label': 'Dismiss notification' });
    await act(async () => dismissButton.props.onClick());

    assert.equal(hasAlert(renderer), false);
    assert.equal(dismissCount, 1);
    await act(async () => t.mock.timers.tick(alertDurations.info));
    assert.equal(dismissCount, 1);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('a notification can override its type default duration', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;

  try {
    await act(async () => {
      renderer = create(React.createElement(
        Alert,
        { type: 'success', duration: 2000 },
        'Short success'
      ));
    });
    await act(async () => t.mock.timers.tick(1999));
    assert.equal(hasAlert(renderer), true);
    await act(async () => t.mock.timers.tick(1));
    assert.equal(hasAlert(renderer), false);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('persistent validation and pending-operation messages do not time out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let validationRenderer;
  let pinRenderer;
  let pendingRenderer;

  try {
    await act(async () => {
      validationRenderer = create(React.createElement(
        Alert,
        { type: 'error', autoDismiss: false },
        'Amount is required'
      ));
      pinRenderer = create(React.createElement(PinModal, {
        visible: true,
        onSubmit: () => {},
        onClose: () => {},
        error: 'PIN does not match',
        loading: false,
      }));
      pendingRenderer = create(React.createElement(PendingOperationNotice, {
        needsResume: true,
        canStartNew: false,
        blockedOperation: null,
        onResume: () => {},
        onStartNew: () => {},
      }));
    });

    await act(async () => t.mock.timers.tick(30000));
    assert.equal(hasAlert(validationRenderer), true);
    assert.match(alertText(validationRenderer), /Amount is required/);
    assert.match(alertText(pinRenderer), /PIN does not match/);
    assert.match(alertText(pendingRenderer), /previous operation may still have completed/i);
    assert.ok(pendingRenderer.root.findByType('button'));
  } finally {
    if (validationRenderer) await act(async () => validationRenderer.unmount());
    if (pinRenderer) await act(async () => pinRenderer.unmount());
    if (pendingRenderer) await act(async () => pendingRenderer.unmount());
  }
});

test('unmounting clears the timer without invoking a stale callback', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let dismissCount = 0;
  let renderer;

  await act(async () => {
    renderer = create(React.createElement(
      Alert,
      { type: 'error', onDismiss: () => { dismissCount += 1; } },
      'Temporary error'
    ));
  });
  await act(async () => renderer.unmount());
  await act(async () => t.mock.timers.tick(alertDurations.error));

  assert.equal(dismissCount, 0);
});
