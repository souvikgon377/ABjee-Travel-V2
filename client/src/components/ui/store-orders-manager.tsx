'use client';

import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Package, MapPin, Phone, Mail, CheckCircle2, AlertCircle, Trash2 } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { modernConfirm } from '@/lib/modernDialog';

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

export function StoreOrdersManager() {
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const fetchOrders = async () => {
    setLoading(true);
    setError('');
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        throw new Error('Not authenticated.');
      }
      const token = await currentUser.getIdToken();
      const res = await fetch('/api/admin/abjee-store/orders', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        throw new Error(payload?.message || 'Failed to load store orders.');
      }
      setOrders(payload.data || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load store orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchOrders();
  }, []);

  const handleUpdateStatus = async (orderId: string, nextStatus: string) => {
    setUpdatingId(orderId);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) throw new Error('Not authenticated.');
      const token = await currentUser.getIdToken();
      const res = await fetch('/api/admin/abjee-store/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ orderId, status: nextStatus }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        throw new Error(payload?.message || 'Failed to update order status.');
      }

      setOrders((prev) =>
        prev.map((order) =>
          order.id === orderId
            ? { ...order, status: nextStatus, updatedAt: new Date().toISOString() }
            : order
        )
      );
    } catch (err: any) {
      alert(err?.message || 'Could not update order status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    const confirmed = await modernConfirm('Are you sure you want to permanently delete this order? This action cannot be undone.', {
      title: 'Delete Order',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    setUpdatingId(orderId);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) throw new Error('Not authenticated.');
      const token = await currentUser.getIdToken();
      const res = await fetch(`/api/admin/abjee-store/orders?orderId=${orderId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const payload = await res.json();
      if (!res.ok || !payload.success) {
        throw new Error(payload?.message || 'Failed to delete order.');
      }

      setOrders((prev) => prev.filter((order) => order.id !== orderId));
    } catch (err: any) {
      alert(err?.message || 'Could not delete order.');
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
      const lowerQuery = searchQuery.toLowerCase();
      const matchesSearch =
        order.id?.toLowerCase().includes(lowerQuery) ||
        order.userEmail?.toLowerCase().includes(lowerQuery) ||
        order.delivery?.fullName?.toLowerCase().includes(lowerQuery) ||
        order.delivery?.phone?.toLowerCase().includes(lowerQuery);
      return matchesStatus && matchesSearch;
    });
  }, [orders, searchQuery, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-1 min-w-[280px] max-w-md items-center gap-2 rounded-lg border border-input bg-background px-3 py-1.5">
          <Search className="h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search by ID, Email, Name, or Phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-input bg-background px-3 py-1.5 text-sm font-semibold outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="created">Created</option>
            <option value="paid">Paid</option>
            <option value="shipped">Shipped</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled</option>
          </select>

          <button
            onClick={fetchOrders}
            disabled={loading}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground transition disabled:opacity-50"
            aria-label="Refresh orders"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Orders Grid */}
      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <div className="text-center">
            <RefreshCw className="h-10 w-10 animate-spin text-primary mx-auto mb-4" />
            <p className="text-muted-foreground text-sm">Loading store orders...</p>
          </div>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-6 text-center text-destructive">
          <AlertCircle className="mx-auto h-8 w-8 mb-2" />
          <h3 className="font-bold">Error loading orders</h3>
          <p className="mt-1 text-sm">{error}</p>
          <button
            onClick={fetchOrders}
            className="mt-4 inline-flex h-9 items-center justify-center rounded-lg bg-destructive px-4 text-xs font-bold text-destructive-foreground hover:bg-destructive/90"
          >
            Retry
          </button>
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-12 text-center">
          <Package className="mx-auto h-12 w-12 text-muted-foreground mb-3" />
          <h3 className="text-lg font-bold">No orders found</h3>
          <p className="mt-1 text-sm text-muted-foreground">Try adjusting your filters or search query.</p>
        </div>
      ) : (
        <div className="grid gap-6">
          {filteredOrders.map((order) => (
            <div
              key={order.id}
              className="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
            >
              {/* Order Header */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border bg-muted/30 px-5 py-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-muted-foreground uppercase">Order ID</span>
                    <span className="font-mono text-sm font-black text-foreground">{order.id}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Placed on {new Date(order.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize border ${
                    order.status === 'paid'
                      ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:bg-emerald-950/20 dark:text-emerald-400'
                      : order.status === 'shipped'
                      ? 'bg-sky-500/10 text-sky-700 border-sky-500/20 dark:bg-sky-950/20 dark:text-sky-400'
                      : order.status === 'delivered'
                      ? 'bg-emerald-600 text-white border-transparent'
                      : order.status === 'cancelled'
                      ? 'bg-rose-500/10 text-rose-700 border-rose-500/20 dark:bg-rose-950/20 dark:text-rose-400'
                      : 'bg-amber-500/10 text-amber-700 border-amber-500/20 dark:bg-amber-950/20 dark:text-amber-400'
                  }`}>
                    {order.status === 'paid' || order.status === 'delivered' ? <CheckCircle2 className="h-3 w-3" /> : null}
                    {order.status}
                  </span>

                  {updatingId === order.id ? (
                    <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />
                  ) : (
                    <div className="flex items-center gap-2">
                      <select
                        value={order.status}
                        disabled={updatingId !== null}
                        onChange={(e) => handleUpdateStatus(order.id, e.target.value)}
                        className="rounded-md border border-input bg-background px-2.5 py-1 text-xs font-bold outline-none"
                      >
                        <option value="created">Mark Created</option>
                        <option value="paid">Mark Paid</option>
                        <option value="shipped">Mark Shipped</option>
                        <option value="delivered">Mark Delivered</option>
                        <option value="cancelled">Mark Cancelled</option>
                      </select>
                      
                      <button
                        type="button"
                        onClick={() => handleDeleteOrder(order.id)}
                        disabled={updatingId !== null}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive hover:text-white transition disabled:opacity-50"
                        title="Delete Order"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Order Info & Items */}
              <div className="grid gap-6 p-5 md:grid-cols-[1fr_320px]">
                {/* Items */}
                <div className="space-y-4">
                  <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Ordered items</h4>
                  <div className="divide-y divide-border">
                    {order.items?.map((item: any, idx: number) => (
                      <div key={idx} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                        {item.image2dUrl ? (
                          <img
                            src={item.image2dUrl}
                            alt={item.title}
                            className="h-12 w-12 rounded-lg object-cover border border-border bg-muted/40"
                          />
                        ) : (
                          <div className="h-12 w-12 rounded-lg bg-muted flex items-center justify-center">
                            <Package className="h-5 w-5 text-muted-foreground" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <h5 className="text-sm font-bold truncate">{item.title}</h5>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            Quantity: {item.quantity} {item.size ? `| Size: ${item.size}` : ''}
                          </p>
                        </div>
                        <div className="text-sm font-extrabold text-right">
                          {formatPrice(item.price * item.quantity, item.currency)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Shipping & Payment summary */}
                <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-4">
                  <div>
                    <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Customer Info</h4>
                    <div className="space-y-1.5 text-xs">
                      <div className="font-bold text-foreground text-sm">{order.delivery?.fullName}</div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Mail className="h-3.5 w-3.5" />
                        <span className="truncate">{order.delivery?.email}</span>
                      </div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Phone className="h-3.5 w-3.5" />
                        <span>{order.delivery?.phone}</span>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-border pt-3">
                    <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-2">Shipping Address</h4>
                    <div className="flex gap-2 text-xs text-muted-foreground leading-normal">
                      <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <div>
                        {order.delivery?.addressLine1}
                        {order.delivery?.addressLine2 ? `, ${order.delivery.addressLine2}` : ''}
                        <br />
                        {order.delivery?.city}, {order.delivery?.state} - {order.delivery?.postalCode}
                        <br />
                        {order.delivery?.country}
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-border pt-3 space-y-2">
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Gateway:</span>
                      <span className="font-bold text-foreground capitalize">{order.paymentGateway?.replace('_', ' ')}</span>
                    </div>
                    {order.walletDiscount > 0 ? (
                      <div className="flex justify-between text-xs text-emerald-700 dark:text-emerald-400">
                        <span>Wallet discount:</span>
                        <span className="font-bold">- {formatPrice(order.walletDiscount, order.currency)}</span>
                      </div>
                    ) : null}
                    <div className="flex justify-between text-sm font-bold border-t border-border/60 pt-2 text-foreground">
                      <span>Amount paid:</span>
                      <span className="text-rose-600 dark:text-rose-400">{formatPrice(order.amount, order.currency)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
