import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('wordToPdf');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="wordToPdf"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="wordToPdf" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
