'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, getDocs, updateDoc } from 'firebase/firestore';
import { Box, ImagePlus, Plus, Save, Trash2, Upload, Pencil, X } from 'lucide-react';
import { firestoreDb } from '@/lib/firebaseFirestore';
import { compressImageFile } from '@/lib/r2FileUpload';
import { modernConfirm } from '@/lib/modernDialog';
import { authorizedFetch } from '@/lib/authFetch';
import type { AbjeeStoreItem, AbjeeStoreItemForm } from '@/types/abjeeStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { Switch } from '@/components/ui/switch';

const EMPTY_FORM: AbjeeStoreItemForm = {
  title: '',
  description: '',
  price: 0,
  currency: 'INR',
  image2dUrl: '',
  image3dUrl: '',
  image3dFileName: '',
  hasSizes: false,
  isActive: true,
  priority: 10,
};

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

async function uploadStoreAsset(file: File, folder: string): Promise<{ url: string; key?: string }> {
  const form = new FormData();
  form.append('file', file);
  form.append('folder', folder);

  const response = await authorizedFetch('/api/upload', {
    method: 'POST',
    body: form,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || 'Upload failed');
  }

  const url = payload?.data?.url || payload?.url;
  if (!url) {
    throw new Error('Upload completed without a public URL');
  }

  return { url, key: payload?.data?.key || payload?.key };
}

export function AbjeeStoreManager() {
  const [items, setItems] = useState<AbjeeStoreItem[]>([]);
  const [form, setForm] = useState<AbjeeStoreItemForm>(EMPTY_FORM);
  const [image2dFile, setImage2dFile] = useState<File | null>(null);
  const [image3dFile, setImage3dFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [editingItem, setEditingItem] = useState<AbjeeStoreItem | null>(null);

  const fetchItems = useCallback(async () => {
    const snapshot = await getDocs(collection(firestoreDb, 'abjee_store_items'));
    const rows = snapshot.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<AbjeeStoreItem, 'id'>) }))
      .sort((a, b) => {
        const priorityDiff = (a.priority ?? 100) - (b.priority ?? 100);
        if (priorityDiff !== 0) return priorityDiff;
        return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
      });

    setItems(rows);
  }, []);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const activeCount = useMemo(() => items.filter((item) => item.isActive).length, [items]);

  const updateForm = (key: keyof AbjeeStoreItemForm, value: string | number | boolean) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const addItem = async () => {
    const title = form.title.trim();
    const description = form.description.trim();
    const price = Number(form.price);

    if (!title) {
      alert('Title is required.');
      return;
    }

    if (!Number.isFinite(price) || price < 0) {
      alert('Price must be a valid number.');
      return;
    }

    setSaving(true);
    setMessage('');
    try {
      let image2dUrl = form.image2dUrl.trim();
      let image3dUrl = form.image3dUrl?.trim() || '';
      let image3dFileName = form.image3dFileName?.trim() || '';

      if (image2dFile) {
        const preparedImage = await compressImageFile(image2dFile, {
          maxSizeBytes: 1024 * 1024,
          maxDimension: 1800,
        });
        image2dUrl = (await uploadStoreAsset(preparedImage, 'abjee-store/2d')).url;
      }

      if (!image2dUrl) {
        alert('Please upload or paste a 2D image URL.');
        return;
      }

      if (image3dFile) {
        image3dUrl = (await uploadStoreAsset(image3dFile, 'abjee-store/3d')).url;
        image3dFileName = image3dFile.name;
      }

      const now = Date.now();
      await addDoc(collection(firestoreDb, 'abjee_store_items'), {
        title,
        description,
        price,
        currency: (form.currency || 'INR').trim().toUpperCase(),
        image2dUrl,
        image3dUrl,
        image3dFileName,
        hasSizes: form.hasSizes === true,
        isActive: form.isActive,
        priority: Number(form.priority || 0),
        updatedAt: now,
        createdAt: now,
      });

      setForm(EMPTY_FORM);
      setImage2dFile(null);
      setImage3dFile(null);
      setMessage('Goodie added to ABJee Store.');
      await fetchItems();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to add store item.';
      setMessage(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const saveItem = async (item: AbjeeStoreItem) => {
    await updateDoc(doc(firestoreDb, 'abjee_store_items', item.id), {
      title: item.title.trim(),
      description: item.description.trim(),
      price: Number(item.price || 0),
      currency: (item.currency || 'INR').trim().toUpperCase(),
      image2dUrl: item.image2dUrl.trim(),
      image3dUrl: item.image3dUrl?.trim() || '',
      image3dFileName: item.image3dFileName?.trim() || '',
      hasSizes: item.hasSizes === true,
      isActive: item.isActive,
      priority: Number(item.priority || 0),
      updatedAt: Date.now(),
    });
    await fetchItems();
  };

  const removeItem = async (id: string) => {
    const confirmed = await modernConfirm('Delete this store goodie?', {
      title: 'Delete Store Item',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      destructive: true,
    });
    if (!confirmed) return;
    await deleteDoc(doc(firestoreDb, 'abjee_store_items', id));
    await fetchItems();
  };

  return (
    <div className="space-y-6">
      <Card className="border border-rose-200/70 bg-linear-to-br from-rose-50 via-white to-sky-50 dark:from-rose-950/20 dark:via-background dark:to-sky-950/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Box className="h-5 w-5 text-rose-600" />
            Add Store Goodie
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Title *</Label>
              <Input value={form.title} onChange={(e) => updateForm('title', e.target.value)} placeholder="ABJee Travel Hoodie" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Price *</Label>
                <Input type="number" min={0} step="0.01" value={form.price} onChange={(e) => updateForm('price', Number(e.target.value || 0))} />
              </div>
              <div className="space-y-2">
                <Label>Currency</Label>
                <Input value={form.currency} onChange={(e) => updateForm('currency', e.target.value.toUpperCase())} placeholder="INR" />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <RichTextEditor
              id="abjee-store-description"
              label="Description"
              value={form.description}
              onChange={(value) => updateForm('description', value)}
              helperText="Use formatting for product details, feature lists, sizing notes, and care instructions."
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              <Label>2D Image *</Label>
              <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-background/70 p-3">
                <Input type="file" accept="image/*" onChange={(e) => setImage2dFile(e.target.files?.[0] || null)} />
                <Input value={form.image2dUrl} onChange={(e) => updateForm('image2dUrl', e.target.value)} placeholder="Or paste an existing 2D image URL" />
                {image2dFile ? <p className="text-xs text-muted-foreground">{image2dFile.name} selected</p> : null}
              </div>
            </div>

            <div className="space-y-2">
              <Label>3D Image / Model</Label>
              <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-background/70 p-3">
                <Input type="file" accept="image/*,.glb,.gltf,.obj,.fbx,.usdz" onChange={(e) => setImage3dFile(e.target.files?.[0] || null)} />
                <Input value={form.image3dUrl} onChange={(e) => updateForm('image3dUrl', e.target.value)} placeholder="Or paste an existing 3D asset URL" />
                {image3dFile ? <p className="text-xs text-muted-foreground">{image3dFile.name} selected</p> : null}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto] md:items-end">
            <div className="space-y-2">
              <Label>Priority (lower first)</Label>
              <Input type="number" value={form.priority} onChange={(e) => updateForm('priority', Number(e.target.value || 0))} />
            </div>
            <div className="flex items-center gap-3 rounded-md border border-border bg-background px-3 py-2">
              <Switch checked={form.isActive} onCheckedChange={(value) => updateForm('isActive', value)} />
              <span className="text-sm text-muted-foreground">Visible in store</span>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-md border border-border bg-background px-3 py-2">
            <Switch checked={form.hasSizes === true} onCheckedChange={(value) => updateForm('hasSizes', value)} />
            <div>
              <div className="text-sm font-medium">This product has size options</div>
              <div className="text-xs text-muted-foreground">Turn on for T-shirts or apparel; leave off for keychains and accessories.</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={addItem} disabled={saving}>
              {saving ? <Upload className="mr-2 h-4 w-4 animate-pulse" /> : <Plus className="mr-2 h-4 w-4" />}
              {saving ? 'Saving...' : 'Add Goodie'}
            </Button>
            {message ? <span className="text-sm text-muted-foreground">{message}</span> : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Store Goodies ({items.length})</CardTitle>
          <p className="text-sm text-muted-foreground">{activeCount} active items are visible on the public ABJee Store page.</p>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No store goodies yet.</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setEditingItem(item)}
                  className="group relative cursor-pointer overflow-hidden rounded-xl border border-border bg-card p-4 transition hover:border-rose-300 hover:shadow-md"
                >
                  <div className="flex gap-4">
                    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted border border-border">
                      {item.image2dUrl ? (
                        <img src={item.image2dUrl} alt={item.title} className="h-full w-full object-cover transition group-hover:scale-105" />
                      ) : (
                        <ImagePlus className="h-5 w-5 text-muted-foreground m-auto" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="font-bold truncate text-sm">{item.title}</h4>
                      <p className="text-rose-600 dark:text-rose-400 font-extrabold text-xs mt-1">
                        {formatPrice(item.price, item.currency)}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <span className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold border ${
                          item.isActive
                            ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20'
                            : 'bg-muted text-muted-foreground border-border'
                        }`}>
                          {item.isActive ? 'Active' : 'Inactive'}
                        </span>
                        {item.hasSizes && (
                          <span className="inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold bg-sky-500/10 text-sky-700 border border-sky-500/20">
                            Sizes
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  
                  <div className="mt-4 flex items-center justify-end gap-2 border-t border-border/50 pt-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingItem(item);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input px-3 text-xs font-semibold hover:bg-muted transition"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeItem(item.id);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive hover:text-white transition"
                      title="Delete Goodie"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Modal Popup */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="relative w-full max-w-3xl rounded-xl border border-border bg-card shadow-2xl flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between border-b border-border p-4">
              <h3 className="text-lg font-bold">Edit Store Goodie</h3>
              <button
                onClick={() => setEditingItem(null)}
                className="rounded-lg p-1.5 hover:bg-muted transition text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            
            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Title *</Label>
                  <Input
                    value={editingItem.title}
                    onChange={(e) => setEditingItem(prev => prev ? { ...prev, title: e.target.value } : null)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>Price *</Label>
                    <Input
                      type="number"
                      min={0}
                      step="0.01"
                      value={editingItem.price}
                      onChange={(e) => setEditingItem(prev => prev ? { ...prev, price: Number(e.target.value || 0) } : null)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Currency</Label>
                    <Input
                      value={editingItem.currency}
                      onChange={(e) => setEditingItem(prev => prev ? { ...prev, currency: e.target.value.toUpperCase() } : null)}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <RichTextEditor
                  id={`abjee-store-edit-description-${editingItem.id}`}
                  label="Description"
                  value={editingItem.description}
                  onChange={(value) => setEditingItem(prev => prev ? { ...prev, description: value } : null)}
                  helperText="Rich text is shown on the public product detail page."
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>2D Image URL</Label>
                  <Input
                    value={editingItem.image2dUrl}
                    onChange={(e) => setEditingItem(prev => prev ? { ...prev, image2dUrl: e.target.value } : null)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>3D Asset URL</Label>
                  <Input
                    value={editingItem.image3dUrl || ''}
                    onChange={(e) => setEditingItem(prev => prev ? { ...prev, image3dUrl: e.target.value } : null)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label>Priority (lower first)</Label>
                  <Input
                    type="number"
                    value={editingItem.priority}
                    onChange={(e) => setEditingItem(prev => prev ? { ...prev, priority: Number(e.target.value || 0) } : null)}
                  />
                </div>
                <div className="flex items-center gap-3 rounded-md border border-border bg-background px-3 py-2 h-10 self-end">
                  <Switch
                    checked={editingItem.isActive}
                    onCheckedChange={(value) => setEditingItem(prev => prev ? { ...prev, isActive: value } : null)}
                  />
                  <span className="text-sm text-muted-foreground">Visible</span>
                </div>
                <div className="flex items-center gap-3 rounded-md border border-border bg-background px-3 py-2 h-10 self-end">
                  <Switch
                    checked={editingItem.hasSizes !== false}
                    onCheckedChange={(value) => setEditingItem(prev => prev ? { ...prev, hasSizes: value } : null)}
                  />
                  <span className="text-sm text-muted-foreground">Has sizes</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-border p-4 bg-muted/20">
              <Button variant="outline" onClick={() => setEditingItem(null)}>Cancel</Button>
              <Button
                onClick={async () => {
                  await saveItem(editingItem);
                  setEditingItem(null);
                }}
              >
                <Save className="mr-2 h-4 w-4" />
                Save Changes
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
