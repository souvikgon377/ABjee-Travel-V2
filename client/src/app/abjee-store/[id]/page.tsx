'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Box,
  CheckCircle2,
  Cuboid,
  ExternalLink,
  Minus,
  Plus,
  Ruler,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Truck,
} from 'lucide-react';
import Header1 from '@/components/mvpblocks/header-1';
import Footer4Col from '@/components/mvpblocks/footer-4col';
import { AbjeeStoreCartButton } from '@/components/ui/abjee-store-cart-button';
import { RICH_TEXT_DISPLAY_CLASS, sanitizeRichTextHtmlForDisplay } from '@/lib/richTextDisplay';
import type { AbjeeStoreItem } from '@/types/abjeeStore';

const PRODUCT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const STORE_EMAIL = 'info@abjeetravel.com';
const CART_STORAGE_KEY = 'abjee-store-cart';
const CART_UPDATED_EVENT = 'abjee-store-cart-updated';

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

export default function AbjeeStoreDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const productId = String(params?.id || '');
  const [items, setItems] = useState<AbjeeStoreItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedSize, setSelectedSize] = useState('M');
  const [quantity, setQuantity] = useState(1);
  const [cartMessage, setCartMessage] = useState('');

  useEffect(() => {
    let isMounted = true;

    const loadItems = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await fetch('/api/abjee-store?limit=100');
        const payload = await response.json();
        if (!response.ok || !payload.success) {
          throw new Error(payload?.message || 'Failed to load product details.');
        }

        if (isMounted) {
          setItems(Array.isArray(payload.data) ? payload.data : []);
        }
      } catch (fetchError) {
        if (isMounted) {
          setError(fetchError instanceof Error ? fetchError.message : 'Failed to load product details.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void loadItems();

    return () => {
      isMounted = false;
    };
  }, []);

  const item = useMemo(() => items.find((row) => row.id === productId), [items, productId]);
  const relatedItems = useMemo(() => items.filter((row) => row.id !== productId).slice(0, 3), [items, productId]);
  const hasSizes = item?.hasSizes !== false;
  const total = Number(item?.price || 0) * quantity;

  const expectedDeliveryDate = useMemo(() => {
    const target = new Date();
    target.setDate(target.getDate() + 10);
    return target.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }, []);

  const buyNowHref = useMemo(() => {
    if (!item) return `mailto:${STORE_EMAIL}`;

    const subject = `ABJee Store order request: ${item.title}`;
    const body = [
      'Hello ABJee Travel Team,',
      '',
      'I want to buy this ABJee Store product.',
      '',
      `Product: ${item.title}`,
      `Product ID: ${item.id}`,
      ...(hasSizes ? [`Size: ${selectedSize}`] : []),
      `Quantity: ${quantity}`,
      `Total: ${formatPrice(total, item.currency)}`,
      '',
      'My delivery details:',
      'Name:',
      'Phone:',
      'Address:',
      '',
      'Please confirm availability and payment details.',
    ].join('\n');

    return `mailto:${STORE_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }, [hasSizes, item, quantity, selectedSize, total]);

  const addToCart = () => {
    if (!item || typeof window === 'undefined') return;

    const cartItem = {
      id: item.id,
      title: item.title,
      price: Number(item.price || 0),
      currency: item.currency || 'INR',
      image2dUrl: item.image2dUrl,
      quantity,
      size: hasSizes ? selectedSize : null,
      addedAt: Date.now(),
    };

    try {
      const existingCart = JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY) || '[]');
      const cartRows = Array.isArray(existingCart) ? existingCart : [];
      const existingIndex = cartRows.findIndex((row) => row?.id === cartItem.id && row?.size === cartItem.size);

      if (existingIndex >= 0) {
        cartRows[existingIndex] = {
          ...cartRows[existingIndex],
          quantity: Number(cartRows[existingIndex]?.quantity || 0) + quantity,
          addedAt: cartItem.addedAt,
        };
      } else {
        cartRows.push(cartItem);
      }

      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartRows));
      window.dispatchEvent(new Event(CART_UPDATED_EVENT));
      setCartMessage(`${item.title} added to cart.`);
    } catch {
      setCartMessage('Could not update cart. Please try again.');
    }
  };

  const buyNow = () => {
    addToCart();
    router.push('/abjee-store/checkout');
  };

  return (
    <div className="min-h-screen bg-white font-sans text-slate-950 dark:bg-black dark:text-white">
      <Header1 />
      <div className="h-10 bg-white dark:bg-black" />

      <main className="mx-auto max-w-7xl px-4 py-8 lg:py-12">
        <Link
          href="/abjee-store"
          className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-600 transition hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to store
        </Link>

        {loading ? (
          <div className="grid gap-8 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="aspect-square animate-pulse rounded-lg bg-slate-100 dark:bg-slate-900" />
            <div className="space-y-4">
              <div className="h-10 w-3/4 animate-pulse rounded bg-slate-100 dark:bg-slate-900" />
              <div className="h-24 animate-pulse rounded bg-slate-100 dark:bg-slate-900" />
              <div className="h-48 animate-pulse rounded bg-slate-100 dark:bg-slate-900" />
            </div>
          </div>
        ) : error ? (
          <div className="flex min-h-80 flex-col items-center justify-center rounded-lg border border-rose-200 bg-rose-50 p-8 text-center dark:border-rose-900/50 dark:bg-rose-950/20">
            <ShoppingBag className="mb-3 h-8 w-8 text-rose-600" />
            <h1 className="text-2xl font-bold">Could not load this product</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{error}</p>
          </div>
        ) : !item ? (
          <div className="flex min-h-80 flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-8 text-center dark:border-slate-800 dark:bg-slate-950">
            <ShoppingBag className="mb-3 h-8 w-8 text-rose-600" />
            <h1 className="text-2xl font-bold">Product not found</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">This store item may be unavailable or unpublished.</p>
          </div>
        ) : (
          <>
            <section className="grid gap-8 lg:grid-cols-[0.95fr_1.05fr] lg:items-start">
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                <div className="aspect-square bg-slate-50 dark:bg-slate-900">
                  <img src={item.image2dUrl} alt={item.title} className="h-full w-full object-cover" />
                </div>
                {item.image3dUrl ? (
                  <a
                    href={item.image3dUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-3 border-t border-white/10 px-5 py-4 text-sm font-semibold text-white transition hover:bg-white/10"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Cuboid className="h-4 w-4 text-sky-300" />
                      View 3D product asset
                    </span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                ) : null}
              </div>

              <div className="space-y-6">
                <div>
                  <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-sm font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300">
                    <Box className="h-4 w-4" />
                    ABJee Store Goodie
                  </div>
                  <h1 className="text-4xl font-black tracking-tight text-slate-950 dark:text-white md:text-5xl">{item.title}</h1>
                  <p className="mt-4 text-3xl font-black text-rose-600 dark:text-rose-300">
                    {formatPrice(Number(item.price || 0), item.currency)}
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
                  <h2 className="mb-3 text-lg font-bold">Product details</h2>
                  {item.description ? (
                    <div
                      className={RICH_TEXT_DISPLAY_CLASS}
                      dangerouslySetInnerHTML={{ __html: sanitizeRichTextHtmlForDisplay(item.description) }}
                    />
                  ) : (
                    <p className="text-sm leading-7 text-slate-600 dark:text-slate-300">
                      Official ABJee Travel store goodie.
                    </p>
                  )}
                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <ShieldCheck className="mb-2 h-5 w-5 text-emerald-600" />
                      <div className="text-sm font-bold">Official item</div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Published by ABJee Travel</div>
                    </div>
                    {hasSizes ? (
                      <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                        <Ruler className="mb-2 h-5 w-5 text-sky-600" />
                        <div className="text-sm font-bold">Sizes available</div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{PRODUCT_SIZES.join(', ')}</div>
                      </div>
                    ) : null}
                    <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <Truck className="mb-2 h-5 w-5 text-amber-600" />
                      <div className="text-sm font-bold">Delivery</div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Expected by {expectedDeliveryDate}</div>
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex items-center gap-2 text-lg font-bold">
                    <ShoppingBag className="h-5 w-5 text-rose-600" />
                    Buy now
                  </div>

                  <div className="mt-5 space-y-5">
                    {hasSizes ? (
                      <div>
                        <div className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Select size</div>
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                          {PRODUCT_SIZES.map((size) => (
                            <button
                              key={size}
                              type="button"
                              onClick={() => setSelectedSize(size)}
                              className={`h-11 rounded-lg border text-sm font-bold transition ${
                                selectedSize === size
                                  ? 'border-rose-600 bg-rose-600 text-white'
                                  : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 dark:border-slate-700 dark:bg-black dark:text-slate-200'
                              }`}
                              aria-pressed={selectedSize === size}
                            >
                              {size}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Quantity</div>
                        <div className="inline-flex h-11 items-center overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-black">
                          <button
                            type="button"
                            onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                            className="flex h-11 w-11 items-center justify-center text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-900"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="flex h-11 min-w-12 items-center justify-center border-x border-slate-200 px-4 text-sm font-bold dark:border-slate-700">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => setQuantity((value) => Math.min(10, value + 1))}
                            className="flex h-11 w-11 items-center justify-center text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-900"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-sm font-semibold text-slate-500 dark:text-slate-400">Total</div>
                        <div className="text-2xl font-black text-slate-950 dark:text-white">
                          {formatPrice(total, item.currency)}
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={buyNow}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-rose-600 px-5 text-sm font-bold text-white transition hover:bg-rose-700"
                      >
                        <ShoppingBag className="h-4 w-4" />
                        Buy now
                      </button>
                      <button
                        type="button"
                        onClick={addToCart}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-sm font-bold text-slate-800 transition hover:border-rose-300 hover:text-rose-600 dark:border-slate-700 dark:bg-black dark:text-slate-100"
                      >
                        <ShoppingCart className="h-4 w-4" />
                        Add to cart
                      </button>
                    </div>

                    {cartMessage ? (
                      <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm font-medium text-sky-800 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-sky-200">
                        {cartMessage}
                      </div>
                    ) : null}

                    <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      Buy now automatically adds this item to your cart and redirects you to the delivery details and secure payment page.
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {relatedItems.length > 0 ? (
              <section className="mt-12 border-t border-slate-200 pt-8 dark:border-slate-800">
                <h2 className="text-2xl font-black">More from ABJee Store</h2>
                <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {relatedItems.map((relatedItem) => (
                    <Link
                      key={relatedItem.id}
                      href={`/abjee-store/${relatedItem.id}`}
                      className="group overflow-hidden rounded-lg border border-slate-200 bg-white transition hover:-translate-y-1 hover:border-rose-300 hover:shadow-xl dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="aspect-[4/3] overflow-hidden bg-slate-100 dark:bg-slate-900">
                        <img src={relatedItem.image2dUrl} alt={relatedItem.title} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" />
                      </div>
                      <div className="p-4">
                        <div className="line-clamp-1 font-bold">{relatedItem.title}</div>
                        <div className="mt-2 text-sm font-bold text-rose-600 dark:text-rose-300">
                          {formatPrice(Number(relatedItem.price || 0), relatedItem.currency)}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        )}
      </main>

      <Footer4Col />
      <AbjeeStoreCartButton />
    </div>
  );
}
