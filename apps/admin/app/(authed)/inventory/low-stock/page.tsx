import { InventoryNav } from '@/components/admin/inventory/InventoryNav';
import { LowStock } from '@/components/admin/inventory/LowStock';

export default function LowStockPage() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Inventory</h2>
        <p className="mt-1 text-gray-500">
          Stock at or below its reorder point, and where each threshold comes from.
        </p>
      </div>
      <InventoryNav />
      <LowStock />
    </div>
  );
}
