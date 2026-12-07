import { ProductReport } from '@/components/admin/reports/ProductReport';
import { DigestToggle } from '@/components/admin/reports/DigestToggle';
export default function ProductReportPage() {
  return (
    <div className="space-y-6">
      <ProductReport />
      <DigestToggle />
    </div>
  );
}
