export function formatMoney(amount, currency = 'USD') {
  const value = Number(amount || 0).toFixed(2);
  return currency === 'USD' ? `$${value}` : `ZWL ${value}`;
}

export function describeTransaction(txn) {
  const amount = formatMoney(txn.amount, txn.currency);
  const status = txn.status_display || txn.status || 'Unknown';
  const date = txn.created_at ? new Date(txn.created_at).toLocaleString() : 'Date unavailable';
  const displayType = txn.display_type || txn.transaction_type_display || txn.transaction_type;
  const counterparty = txn.counterparty_name || txn.merchant_name || txn.receiver_name || txn.sender_name;
  const txnTypeLabel = txn.transaction_type === 'SEND' ? 'P2P' : txn.transaction_type === 'MERCHANT_PAYMENT' ? 'P2M' : '';

  let direction = '';

  if (displayType === 'Received') {
    direction = `Received from ${counterparty || 'Unknown sender'}`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `${direction} (P2P)`,
      type: 'Received',
      counterparty: counterparty || 'Unknown sender',
      direction,
      amount,
      date,
      status,
      tone: 'positive',
      txnType: 'P2P',
    };
  }

  if (txn.transaction_type === 'MERCHANT_PAYMENT' && txn.sender_type === 'MERCHANT') {
    const receiverName = txn.receiver_name || counterparty || 'Customer';
    direction = `Merchant paid ${receiverName}`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `Paid from merchant wallet`,
      type: 'Merchant Payment',
      counterparty: receiverName,
      direction,
      amount,
      date,
      status,
      tone: 'negative',
      txnType: 'M2P',
    };
  }

  if (displayType === 'Paid' || txn.transaction_type === 'MERCHANT_PAYMENT') {
    const merchantName = txn.merchant_name || counterparty || 'Unknown business';
    direction = `Paid to Business: ${merchantName}`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `Paid to ${merchantName} (P2M)`,
      type: 'Paid',
      counterparty: merchantName,
      direction,
      amount,
      date,
      status,
      tone: 'negative',
      txnType: 'P2M',
    };
  }

  if (displayType === 'Sent' || txn.transaction_type === 'SEND') {
    direction = `Sent to ${counterparty || 'Unknown recipient'}`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `${direction} (P2P)`,
      type: 'Sent',
      counterparty: counterparty || 'Unknown recipient',
      direction,
      amount,
      date,
      status,
      tone: 'negative',
      txnType: 'P2P',
    };
  }

  if (txn.transaction_type === 'DEPOSIT') {
    direction = `Deposited ${amount}`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `Deposited from linked account`,
      type: 'Deposit',
      counterparty: 'Linked account',
      direction,
      amount,
      date,
      status,
      tone: 'positive',
      txnType: '',
    };
  }

  if (txn.transaction_type === 'MERCHANT_DEPOSIT') {
    direction = `Merchant deposit ${amount}`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `Deposited from linked account`,
      type: 'Merchant Deposit',
      counterparty: 'Linked account',
      direction,
      amount,
      date,
      status,
      tone: 'positive',
      txnType: '',
    };
  }

  if (txn.transaction_type === 'MERCHANT_WITHDRAW') {
    direction = `Merchant withdraw ${amount}`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `Withdrew to linked account`,
      type: 'Merchant Withdraw',
      counterparty: 'Linked account',
      direction,
      amount,
      date,
      status,
      tone: 'negative',
      txnType: '',
    };
  }

  if (txn.transaction_type === 'MERCHANT_TRANSFER_TO_PERSONAL' || txn.transaction_type === 'MERCHANT_TO_PERSONAL') {
    direction = `Transferred to personal wallet`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `Moved from merchant wallet`,
      type: 'Transfer to Personal',
      counterparty: 'Personal wallet',
      direction,
      amount,
      date,
      status,
      tone: 'negative',
      txnType: '',
    };
  }

  if (txn.transaction_type === 'WITHDRAW') {
    direction = `Withdrew ${amount}`;
    return {
      title: `${amount} → ${direction}`,
      subtitle: `Withdrew to linked account`,
      type: 'Withdraw',
      counterparty: 'Linked account',
      direction,
      amount,
      date,
      status,
      tone: 'negative',
      txnType: '',
    };
  }

  const fallbackLabel = displayType || 'Transaction';
  direction = `${fallbackLabel} ${amount}`;
  return {
    title: `${amount} → ${direction}`,
    subtitle: `${fallbackLabel} - ${counterparty || ''}`,
    type: fallbackLabel,
    counterparty: counterparty || 'Not available',
    direction,
    amount,
    date,
    status,
    tone: 'neutral',
    txnType: txnTypeLabel,
  };
}
