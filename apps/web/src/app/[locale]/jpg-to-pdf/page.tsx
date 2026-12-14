import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('jpgToPdf');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="jpgToPdf"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="jpgToPdf" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
