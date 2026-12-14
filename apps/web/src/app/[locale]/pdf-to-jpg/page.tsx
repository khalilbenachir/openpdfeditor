import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('pdfToJpg');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="pdfToJpg"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="pdfToJpg" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
