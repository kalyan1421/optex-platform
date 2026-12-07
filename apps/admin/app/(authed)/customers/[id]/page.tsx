import { Customer360 } from '@/components/admin/Customer360';

export default async function CustomerOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <Customer360 customerId={id} />;
}
