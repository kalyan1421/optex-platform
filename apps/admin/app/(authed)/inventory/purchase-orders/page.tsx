import { InventoryNav } from '@/components/admin/inventory/InventoryNav';
import { PurchaseOrders } from '@/components/admin/inventory/PurchaseOrders';

export default function PurchaseOrdersPage() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Inventory</h2>
        <p className="mt-1 text-gray-500">Order stock from suppliers and track what has arrived.</p>
      </div>
      <InventoryNav />
      <PurchaseOrders />
    </div>
  );
}
