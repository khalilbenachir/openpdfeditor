import { EditPdfApp } from '@/viewer/EditPdfApp';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('sign');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="sign"
      render={(chrome) => <EditPdfApp mode="sign" chrome={chrome} />}
    />
  );
}
