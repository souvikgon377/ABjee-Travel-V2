import { NextRequest } from 'next/server';
import { authenticateRequest, AuthError, invalidateUserProfileCache } from '@/lib/server/auth';
import { fail, ok } from '@/lib/server/http';
import { adminDb, FieldValue } from '@/lib/server/firebaseAdminFirestore';
import { sendEmail } from '@/lib/server/mail';
import { generateOrderPlacedEmailHtml } from '@/lib/server/storeMailTemplates';

export const runtime = 'nodejs';

type StoreCartInput = {
  id?: unknown;
  quantity?: unknown;
  size?: unknown;
};

type DeliveryInput = {
  fullName?: unknown;
  email?: unknown;
  phone?: unknown;
  addressLine1?: unknown;
  addressLine2?: unknown;
  city?: unknown;
  state?: unknown;
  postalCode?: unknown;
  country?: unknown;
  notes?: unknown;
};

const getRazorpayAuthHeader = () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error('Razorpay credentials are missing');
  }

  return {
    keyId,
    authHeader: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
  };
};

const cleanText = (value: unknown, maxLength: number) => String(value || '').trim().slice(0, maxLength);

const normalizeDelivery = (raw: DeliveryInput) => ({
  fullName: cleanText(raw.fullName, 120),
  email: cleanText(raw.email, 180),
  phone: cleanText(raw.phone, 40),
  addressLine1: cleanText(raw.addressLine1, 220),
  addressLine2: cleanText(raw.addressLine2, 220),
  city: cleanText(raw.city, 100),
  state: cleanText(raw.state, 100),
  postalCode: cleanText(raw.postalCode, 30),
  country: cleanText(raw.country, 100) || 'India',
  notes: cleanText(raw.notes, 500),
});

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

const getStoreOrderPricing = async (items: StoreCartInput[]) => {
  const normalizedItems = items
    .map((item) => ({
      id: cleanText(item.id, 120),
      quantity: Math.max(1, Math.min(99, Math.floor(Number(item.quantity || 1)))),
      size: item.size ? cleanText(item.size, 20) : null,
    }))
    .filter((item) => item.id);

  if (normalizedItems.length === 0) {
    throw new Error('Cart is empty.');
  }

  const productIds = Array.from(new Set(normalizedItems.map((item) => item.id)));
  const productDocs = await Promise.all(productIds.map((id) => adminDb.collection('abjee_store_items').doc(id).get()));
  const productsById = new Map<string, Record<string, any>>();

  productDocs.forEach((snapshot) => {
    if (snapshot.exists) {
      productsById.set(snapshot.id, snapshot.data() as Record<string, any>);
    }
  });

  let currency = 'INR';
  const orderItems = normalizedItems.map((item) => {
    const product = productsById.get(item.id);
    if (!product || product.isActive === false) {
      throw new Error('One or more cart items are no longer available.');
    }

    const price = Math.max(0, Number(product.price || 0));
    currency = typeof product.currency === 'string' && product.currency.trim() ? product.currency.trim().toUpperCase() : currency;

    return {
      id: item.id,
      title: String(product.title || 'ABJee Store item'),
      price,
      currency,
      image2dUrl: String(product.image2dUrl || ''),
      quantity: item.quantity,
      size: product.hasSizes !== false ? item.size : null,
      lineTotal: Math.round(price * item.quantity * 100) / 100,
    };
  });

  const subtotal = Math.round(orderItems.reduce((total, item) => total + item.lineTotal, 0) * 100) / 100;

  return { orderItems, subtotal, currency };
};

const redeemStoreWalletPoints = async (input: {
  userId: string;
  amount: number;
  orderId: string;
  paymentId?: string | null;
}) => {
  const requestedAmount = Math.max(0, Math.floor(Number(input.amount || 0)));
  if (requestedAmount <= 0) return { redeemedAmount: 0, wallet: null };

  const userRef = adminDb.collection('users').doc(input.userId);
  const walletTransactionRef = userRef.collection('walletTransactions').doc();

  return adminDb.runTransaction(async (transaction) => {
    const userSnap = await transaction.get(userRef);
    if (!userSnap.exists) {
      throw new Error('User profile not found.');
    }

    const userData = userSnap.data() as Record<string, any>;
    const rawWallet = userData.wallet && typeof userData.wallet === 'object' ? userData.wallet : {};
    const availablePoints = Math.max(0, Math.floor(Number(rawWallet.availablePoints || 0)));

    if (availablePoints < requestedAmount) {
      throw new Error('Available ABJee Wallet points changed. Please restart checkout.');
    }

    const monthly = rawWallet.monthly && typeof rawWallet.monthly === 'object' ? rawWallet.monthly : {};
    const updatedWallet = {
      availablePoints: availablePoints - requestedAmount,
      lifetimeEarnedPoints: Math.max(0, Math.floor(Number(rawWallet.lifetimeEarnedPoints || 0))),
      lifetimeRedeemedPoints: Math.max(0, Math.floor(Number(rawWallet.lifetimeRedeemedPoints || 0))) + requestedAmount,
      lifetimeRedeemedRupees: Math.max(0, Math.floor(Number(rawWallet.lifetimeRedeemedRupees || 0))) + requestedAmount,
      monthly,
      updatedAt: FieldValue.serverTimestamp(),
    };

    transaction.set(userRef, { wallet: updatedWallet, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    transaction.set(walletTransactionRef, {
      type: 'store_wallet_redemption',
      points: requestedAmount,
      rupees: requestedAmount,
      requestedAmount,
      orderId: input.orderId,
      paymentId: input.paymentId || null,
      createdAt: FieldValue.serverTimestamp(),
    });

    return { redeemedAmount: requestedAmount, wallet: updatedWallet };
  });
};

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    const body = await req.json().catch(() => ({}));
    const delivery = normalizeDelivery((body.delivery || {}) as DeliveryInput);
    const useWalletPoints = body.useWalletPoints === true;

    if (!delivery.fullName || !delivery.email || !delivery.phone || !delivery.addressLine1 || !delivery.city || !delivery.state || !delivery.postalCode) {
      return fail('Please complete all required delivery fields.', 400);
    }

    const { orderItems, subtotal, currency } = await getStoreOrderPricing(Array.isArray(body.items) ? body.items : []);

    const wallet = user.wallet && typeof user.wallet === 'object' ? (user.wallet as Record<string, any>) : {};
    const availableWalletPoints = Math.max(0, Math.floor(Number(wallet.availablePoints || 0)));
    const walletDiscount = useWalletPoints ? Math.min(subtotal, availableWalletPoints) : 0;
    const payableAmount = Math.max(0, Math.round((subtotal - walletDiscount) * 100) / 100);

    const orderRef = adminDb.collection('abjeeStoreOrders').doc();
    const now = new Date().toISOString();

    const bypassPayment = process.env.NODE_ENV !== 'production' && process.env.BYPASS_PAYMENT === 'true';

    const baseOrderRecord = {
      orderId: orderRef.id,
      userId: user.id,
      userEmail: user.email || delivery.email,
      delivery,
      items: orderItems,
      subtotal,
      walletDiscount,
      walletPointsRedeemed: 0,
      walletUserId: String(user.firebaseUid || user.id),
      amount: payableAmount,
      currency,
      status: (payableAmount <= 0 || bypassPayment) ? 'paid' : 'created',
      paymentGateway: bypassPayment ? 'bypass_test' : (payableAmount <= 0 ? 'abjee_wallet' : 'razorpay'),
      rbRedemptionStatus: walletDiscount > 0 ? ((payableAmount <= 0 || bypassPayment) ? 'redeemed' : 'pending') : 'none',
      createdAt: now,
      updatedAt: now,
    };

    if (payableAmount <= 0 || bypassPayment) {
      let redeemedAmount = 0;
      if (walletDiscount > 0) {
        const redemption = await redeemStoreWalletPoints({
          userId: String(user.firebaseUid || user.id),
          amount: walletDiscount,
          orderId: orderRef.id,
          paymentId: `STORE-WALLET-${orderRef.id}`,
        });
        redeemedAmount = redemption.redeemedAmount;
      }

      await orderRef.set({
        ...baseOrderRecord,
        walletPointsRedeemed: redeemedAmount,
        paidAt: now,
      });
      await invalidateUserProfileCache(String(user.firebaseUid || user.id));

      const recipientEmail = String(delivery.email || user.email || '').trim();
      if (recipientEmail) {
        const itemLines = orderItems.map((item) => `- ${item.title}${item.size ? ` (${item.size})` : ''} x ${item.quantity}: ${formatPrice(item.lineTotal, item.currency)}`).join('\n');
        const emailText = `Hello ${delivery.fullName || user.displayName || 'Traveler'},\n\nYour ABJee Store order has been placed successfully.\n\nOrder ID: ${orderRef.id}\nItems:\n${itemLines}\n\nSubtotal: ${formatPrice(subtotal, currency)}\nWallet Discount: ${formatPrice(walletDiscount, currency)}\nAmount Paid: ${formatPrice(payableAmount, currency)}\n\nDelivery Address:\n${delivery.addressLine1 || ''}\n${delivery.addressLine2 || ''}\n${delivery.city || ''}, ${delivery.state || ''} ${delivery.postalCode || ''}\n${delivery.country || ''}\n\nRegards,\nABjee Travel Team`;

        try {
          const emailHtml = generateOrderPlacedEmailHtml({
            id: orderRef.id,
            delivery,
            items: orderItems,
            currency,
            subtotal,
            walletDiscount,
            amount: payableAmount,
            createdAt: now,
          });

          await sendEmail({
            to: recipientEmail,
            subject: 'ABJee Store Order Confirmed',
            text: emailText,
            html: emailHtml,
          });
        } catch (mailErr) {
          console.error('[StorePayment] Failed to send order placement email:', mailErr);
        }
      }

      return ok({
        requiresPayment: false,
        orderId: orderRef.id,
        amount: 0,
        currency,
        walletDiscount,
        message: bypassPayment ? 'Order placed successfully (Payment bypassed for testing).' : 'Order placed using ABJee Wallet points.',
      });
    }

    const { keyId, authHeader } = getRazorpayAuthHeader();
    const amountInPaise = Math.round(payableAmount * 100);
    const receipt = `store_${Date.now().toString(36)}_${String(user.id).slice(-8)}`.slice(0, 40);

    const razorpayRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountInPaise,
        currency,
        receipt,
        notes: {
          userId: String(user.id),
          type: 'abjee_store',
          storeOrderId: orderRef.id,
          amount: String(payableAmount),
        },
      }),
    });

    const razorpayOrder = await razorpayRes.json().catch(() => ({}));
    if (!razorpayRes.ok || !razorpayOrder?.id) {
      const message = typeof razorpayOrder?.error?.description === 'string'
        ? razorpayOrder.error.description
        : 'Failed to create Razorpay order.';
      return fail(message, 400);
    }

    await orderRef.set({
      ...baseOrderRecord,
      razorpayOrderId: razorpayOrder.id,
      razorpayOrder,
    });

    return ok({
      requiresPayment: true,
      storeOrderId: orderRef.id,
      orderId: razorpayOrder.id,
      amount: amountInPaise,
      currency,
      keyId,
      walletDiscount,
      payableAmount,
    });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return fail(error.message, error.status);
    }
    return fail(error?.message || 'Failed to create store checkout order', 500);
  }
}
