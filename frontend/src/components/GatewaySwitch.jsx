import { useState } from 'react';
import { apiRequest } from '../services/api';
import { resetSiteCache } from '../hooks';
import { Notice } from './ui';

/** ON/OFF switch for online payments. Shown to both Admin and Master Admin. */
export default function GatewaySwitch({ enabled, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const toggle = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const data = await apiRequest('/admin/settings/payment-gateway', {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !enabled }),
      });
      resetSiteCache();
      setMessage(data.message);
      onChange(data.paymentGatewayEnabled);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="white-panel" style={{ marginBottom: 22 }}>
      <div className="switch-row">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div>
            <h3 style={{ fontSize: 17 }}>Online Payment Gateway</h3>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', maxWidth: 520 }}>
              When OFF, members cannot pay online and the office records payments (cash, UPI, cheque, bank transfer) instead.
              When ON, members and public guests with confirmed hall events can use the demo online checkout.
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className={`gateway-state ${enabled ? 'on' : 'off'}`}>{enabled ? 'ON' : 'OFF'}</span>
          <button
            type="button"
            className={`switch ${enabled ? 'on' : ''}`}
            role="switch"
            aria-checked={enabled}
            aria-label="Payment gateway"
            disabled={busy}
            onClick={toggle}
          />
        </div>
      </div>
      <div style={{ marginTop: message || error ? 12 : 0 }}>
        <Notice tone="error">{error}</Notice>
        <Notice tone="success">{message}</Notice>
      </div>
    </div>
  );
}
