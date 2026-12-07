import { PatientHistory } from '@/components/admin/clinic/PatientHistory';

export default async function PatientHistoryPage({
  params,
}: {
  params: Promise<{ customerId: string }>;
}) {
  const { customerId } = await params;
  return <PatientHistory customerId={customerId} />;
}
