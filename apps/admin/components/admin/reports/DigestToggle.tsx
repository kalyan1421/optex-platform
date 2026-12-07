'use client';

/**
 * Weekly report digest switch (wave 4). The digest goes out Mondays 07:00
 * Nairobi to every staff member whose role has `reports.read` (branch roles
 * get their own branch only). Off until switched on; changing it needs
 * `settings.write` and is audit-logged.
 */

import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '../../ui/card';
import { Switch } from '../../ui/switch';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';
import { toastError } from '@/lib/feedback';

export function DigestToggle() {
  const { hasPermission } = useCurrentUser();
  const canEdit = hasPermission('settings.write');
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.ops.digest
      .get()
      .then((s) => setEnabled(s.weeklyDigestEnabled))
      .catch(() => setEnabled(null));
  }, []);

  async function change(next: boolean) {
    setSaving(true);
    try {
      const s = await api.ops.digest.update({ weeklyDigestEnabled: next });
      setEnabled(s.weeklyDigestEnabled);
      toast.success(s.weeklyDigestEnabled ? 'Weekly digest on' : 'Weekly digest off');
    } catch (e) {
      toastError(e, 'Could not change the digest setting');
    } finally {
      setSaving(false);
    }
  }

  if (enabled === null) return null;

  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-4">
        <Mail className="h-5 w-5 shrink-0 text-[#141776]" />
        <div className="flex-1 text-sm">
          <p className="font-medium">Weekly report email</p>
          <p className="text-gray-500">
            Mondays 07:00: last week&apos;s revenue, orders, COD vs online, top 5 products, branch
            ranking and low-stock count, emailed to staff who can read reports.
          </p>
        </div>
        <Switch
          checked={enabled}
          disabled={!canEdit || saving}
          onCheckedChange={(v) => void change(v)}
          aria-label="Send the weekly report email"
        />
      </CardContent>
    </Card>
  );
}
