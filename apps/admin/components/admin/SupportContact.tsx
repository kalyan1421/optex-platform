'use client';

/**
 * WhatsApp support number (SPEC-12 D, app setting `support.whatsapp_number`).
 * When set, the storefront shows a floating WhatsApp button (product pages
 * prefill the product name) and the app shows its WhatsApp action; when
 * empty both are hidden. Permission `content.write`; audit-logged.
 */

import { useCallback, useEffect, useState } from 'react';
import { MessageCircle, Save } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Skeleton } from '../ui/skeleton';
import { api } from '@/lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { toast } from 'sonner';

export function SupportContact() {
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.admin.supportContact.get();
      setSaved(res.whatsappNumber);
      setDraft(res.whatsappNumber ? `+${res.whatsappNumber}` : '');
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load the support contact'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(value: string | null) {
    setSaving(true);
    try {
      const res = await api.admin.supportContact.update(value);
      setSaved(res.whatsappNumber);
      setDraft(res.whatsappNumber ? `+${res.whatsappNumber}` : '');
      toast.success(res.whatsappNumber ? 'WhatsApp number saved' : 'WhatsApp button hidden');
    } catch (e) {
      toastError(e, 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Support contact</h2>
        <p className="mt-1 max-w-2xl text-gray-500">
          The WhatsApp number customers can message from the storefront and the app. Leave it empty
          to hide the WhatsApp button. Changes appear within a few minutes and are recorded in the
          audit log.
        </p>
      </div>

      <LoadError message={loadError} onRetry={() => void load()} />

      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <MessageCircle className="h-4 w-4 text-[#25D366]" />
            WhatsApp number
          </CardTitle>
          <CardDescription>
            {saved
              ? `Live: customers chat with +${saved}.`
              : 'Not set: the WhatsApp button is hidden.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <Skeleton className="h-10 w-full" />
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="whatsapp-number">Number</Label>
                <Input
                  id="whatsapp-number"
                  inputMode="tel"
                  autoComplete="off"
                  maxLength={32}
                  placeholder="0712 345 678 or +254 712 345 678"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <p className="text-xs text-gray-500">
                  Must be a number with WhatsApp. Kenyan numbers starting with 0 are converted to
                  +254.
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                {saved && (
                  <Button variant="outline" onClick={() => void save(null)} disabled={saving}>
                    Hide button
                  </Button>
                )}
                <Button
                  onClick={() => void save(draft.trim() || null)}
                  disabled={saving}
                  className="bg-[#2E3192]"
                >
                  <Save className="mr-2 h-4 w-4" />
                  {saving ? 'Saving…' : 'Save'}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
