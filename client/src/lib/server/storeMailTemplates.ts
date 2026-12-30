import { escapeHtml, sanitizeHrefOrSrc } from './htmlEscape';

const formatPrice = (price: number, currency = 'INR') => {
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: price % 1 === 0 ? 0 : 2,
    }).format(price);
  } catch {
    return `${currency} ${price.toLocaleString('en-IN')}`;
  }
};

const emailStyles = `
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    margin: 0;
    padding: 0;
    background-color: #f8fafc;
    color: #1e293b;
    -webkit-font-smoothing: antialiased;
  }
  .container {
    max-width: 600px;
    margin: 20px auto;
    background-color: #ffffff;
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
    border: 1px border #e2e8f0;
  }
  .header {
    background: linear-gradient(135deg, #e11d48 0%, #f43f5e 100%);
    padding: 32px 24px;
    text-align: center;
    color: #ffffff;
  }
  .header h1 {
    margin: 0;
    font-size: 26px;
    font-weight: 800;
    letter-spacing: -0.025em;
  }
  .header p {
    margin: 8px 0 0 0;
    font-size: 14px;
    color: rgba(255, 255, 255, 0.9);
  }
  .content {
    padding: 32px 24px;
  }
  .welcome-text {
    font-size: 16px;
    line-height: 1.6;
    margin-bottom: 24px;
    font-weight: 500;
  }
  .section-title {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #64748b;
    margin-bottom: 12px;
    border-bottom: 1px solid #f1f5f9;
    padding-bottom: 8px;
  }
  .info-grid {
    width: 100%;
    margin-bottom: 24px;
    border-collapse: collapse;
  }
  .info-label {
    font-size: 12px;
    color: #64748b;
    padding: 6px 0;
    font-weight: 600;
  }
  .info-value {
    font-size: 14px;
    color: #0f172a;
    padding: 6px 0;
    text-align: right;
    font-family: monospace;
    font-weight: bold;
  }
  .item-table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 24px;
  }
  .item-row {
    border-bottom: 1px solid #f1f5f9;
  }
  .item-cell {
    padding: 12px 0;
    vertical-align: middle;
  }
  .item-img {
    width: 48px;
    height: 48px;
    border-radius: 8px;
    object-cover: cover;
    background-color: #f8fafc;
    border: 1px solid #e2e8f0;
  }
  .item-details {
    padding-left: 12px;
  }
  .item-name {
    font-size: 14px;
    font-weight: 700;
    color: #0f172a;
  }
  .item-meta {
    font-size: 12px;
    color: #64748b;
    margin-top: 2px;
  }
  .item-price {
    font-size: 14px;
    font-weight: 700;
    color: #0f172a;
    text-align: right;
  }
  .summary-box {
    background-color: #f8fafc;
    border-radius: 12px;
    padding: 16px;
    margin-bottom: 24px;
    border: 1px solid #f1f5f9;
  }
  .summary-row {
    display: flex;
    justify-content: space-between;
    font-size: 14px;
    padding: 6px 0;
    color: #475569;
  }
  .summary-row.total {
    font-size: 16px;
    font-weight: 800;
    color: #e11d48;
    border-top: 1px dashed #e2e8f0;
    padding-top: 12px;
    margin-top: 6px;
  }
  .address-box {
    background-color: #f8fafc;
    border-radius: 12px;
    padding: 16px;
    border: 1px solid #f1f5f9;
    font-size: 13px;
    line-height: 1.6;
    color: #475569;
  }
  .footer {
    background-color: #f1f5f9;
    padding: 24px;
    text-align: center;
    font-size: 12px;
    color: #64748b;
    border-top: 1px solid #e2e8f0;
  }
  .footer p {
    margin: 4px 0;
  }
  .footer a {
    color: #e11d48;
    text-decoration: none;
    font-weight: 600;
  }
`;

export function generateOrderPlacedEmailHtml(order: any) {
  const delivery = order.delivery || {};
  const items = order.items || [];
  const currency = order.currency || 'INR';

  const itemRowsHtml = items.map((item: any) => {
    const safeImgSrc = sanitizeHrefOrSrc(item.image2dUrl);
    return `
    <tr class="item-row">
      <td class="item-cell" width="48">
        ${safeImgSrc ? `<img src="${safeImgSrc}" alt="${escapeHtml(item.title)}" class="item-img" />` : `<div style="width: 48px; height: 48px; background-color: #f1f5f9; border-radius: 8px; text-align: center; line-height: 48px; color: #94a3b8; font-size: 20px;">📦</div>`}
      </td>
      <td class="item-cell item-details">
        <div class="item-name">${escapeHtml(item.title)}</div>
        <div class="item-meta">Qty: ${escapeHtml(item.quantity)} ${item.size ? `| Size: ${escapeHtml(item.size)}` : ''}</div>
      </td>
      <td class="item-cell item-price">
        ${escapeHtml(formatPrice(Number(item.price || 0) * Number(item.quantity || 0), currency))}
      </td>
    </tr>
  `;
  }).join('');

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Order Placed Successfully</title>
        <style>${emailStyles}</style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Order Confirmed!</h1>
            <p>Thank you for shopping with ABJee Travel Store</p>
          </div>
          <div class="content">
            <div class="welcome-text">
              Hello ${escapeHtml(delivery.fullName || 'Traveler')},
              <br/><br/>
              Your order has been placed successfully and is now being processed. Below is your order details.
            </div>

            <div class="section-title">Order Info</div>
            <table class="info-grid">
              <tr>
                <td class="info-label">Order ID</td>
                <td class="info-value">${escapeHtml(order.orderId || order.id)}</td>
              </tr>
              <tr>
                <td class="info-label">Order Date</td>
                <td class="info-value">${new Date(order.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
              </tr>
            </table>

            <div class="section-title">Items Ordered</div>
            <table class="item-table">
              ${itemRowsHtml}
            </table>

            <div class="section-title">Payment Summary</div>
            <div class="summary-box">
              <div class="summary-row">
                <span>Subtotal</span>
                <span>${formatPrice(order.subtotal, currency)}</span>
              </div>
              ${order.walletDiscount > 0 ? `
                <div class="summary-row" style="color: #10b981;">
                  <span>Wallet Discount</span>
                  <span>-${formatPrice(order.walletDiscount, currency)}</span>
                </div>
              ` : ''}
              <div class="summary-row total">
                <span>Amount Paid</span>
                <span>${formatPrice(order.amount, currency)}</span>
              </div>
            </div>

            <div class="section-title">Delivery Address</div>
            <div class="address-box">
              <strong>${escapeHtml(delivery.fullName)}</strong><br/>
              ${escapeHtml(delivery.addressLine1)}${delivery.addressLine2 ? `, ${escapeHtml(delivery.addressLine2)}` : ''}<br/>
              ${escapeHtml(delivery.city)}, ${escapeHtml(delivery.state)} - ${escapeHtml(delivery.postalCode)}<br/>
              ${escapeHtml(delivery.country)}<br/>
              Phone: ${escapeHtml(delivery.phone)}
            </div>
          </div>
          <div class="footer">
            <p>If you have any questions, reply to this email or contact us at <a href="mailto:info@abjeetravel.com">info@abjeetravel.com</a></p>
            <p style="margin-top: 12px;">© ${new Date().getFullYear()} ABJee Travel. All rights reserved.</p>
          </div>
        </div>
      </body>
    </html>
  `;
}

export function generateOrderStatusUpdateEmailHtml(order: any, nextStatus: string) {
  const delivery = order.delivery || {};

  const safeStatus = escapeHtml(nextStatus);
  let statusHeader = 'Order Update';
  let statusEmoji = '🔔';
  let statusMessage = `Your order status has been updated to: <strong>${safeStatus}</strong>.`;

  if (nextStatus === 'shipped') {
    statusHeader = 'Your Order has Shipped!';
    statusEmoji = '🚚';
    statusMessage = 'Great news! Your package has been handed over to the courier and is on its way to you.';
  } else if (nextStatus === 'delivered') {
    statusHeader = 'Order Delivered!';
    statusEmoji = '🎉';
    statusMessage = 'Your package has been delivered successfully. Thank you for shopping with us!';
  } else if (nextStatus === 'cancelled') {
    statusHeader = 'Order Cancelled';
    statusEmoji = '❌';
    statusMessage = 'Your order has been cancelled. If you did not request this or have questions, please contact support.';
  }

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Order Status Update</title>
        <style>${emailStyles}</style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div style="font-size: 40px; margin-bottom: 10px;">${statusEmoji}</div>
            <h1>${statusHeader}</h1>
            <p>Order ID: ${escapeHtml(order.orderId || order.id)}</p>
          </div>
          <div class="content">
            <div class="welcome-text">
              Hello ${escapeHtml(delivery.fullName || 'Traveler')},
              <br/><br/>
              ${statusMessage}
            </div>

            <div class="section-title">Order Status Details</div>
            <table class="info-grid">
              <tr>
                <td class="info-label">Order ID</td>
                <td class="info-value">${escapeHtml(order.orderId || order.id)}</td>
              </tr>
              <tr>
                <td class="info-label">Updated Status</td>
                <td class="info-value" style="color: #e11d48; text-transform: uppercase;">${safeStatus}</td>
              </tr>
              <tr>
                <td class="info-label">Updated Time</td>
                <td class="info-value">${new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
              </tr>
            </table>

            <div class="section-title">Items Details</div>
            <ul style="font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 24px; padding-left: 20px; margin-top: 0;">
              ${(order.items || []).map((item: any) => `<li style="margin-bottom: 6px;">${escapeHtml(item.title)}${item.size ? ` (${escapeHtml(item.size)})` : ''} x ${escapeHtml(item.quantity)}</li>`).join('')}
            </ul>

            ${nextStatus === 'shipped' && delivery.addressLine1 ? `
              <div class="section-title">Delivery Address</div>
              <div class="address-box">
                <strong>${escapeHtml(delivery.fullName)}</strong><br/>
                ${escapeHtml(delivery.addressLine1)}${delivery.addressLine2 ? `, ${escapeHtml(delivery.addressLine2)}` : ''}<br/>
                ${escapeHtml(delivery.city)}, ${escapeHtml(delivery.state)} - ${escapeHtml(delivery.postalCode)}<br/>
                ${escapeHtml(delivery.country)}
              </div>
            ` : ''}
          </div>
          <div class="footer">
            <p>If you have any questions, reply to this email or contact us at <a href="mailto:info@abjeetravel.com">info@abjeetravel.com</a></p>
            <p style="margin-top: 12px;">© ${new Date().getFullYear()} ABJee Travel. All rights reserved.</p>
          </div>
        </div>
      </body>
    </html>
  `;
}
