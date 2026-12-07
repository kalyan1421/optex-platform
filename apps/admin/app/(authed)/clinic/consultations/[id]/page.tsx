import { ConsultationEditor } from '@/components/admin/clinic/ConsultationEditor';

export default async function ConsultationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ConsultationEditor key={id} id={id} />;
}
