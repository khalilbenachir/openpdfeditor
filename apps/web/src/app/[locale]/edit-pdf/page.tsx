import { EditPdfApp } from '@/viewer/EditPdfApp';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('edit');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute params={params} id="edit" render={(chrome) => <EditPdfApp chrome={chrome} />} />
  );
}
