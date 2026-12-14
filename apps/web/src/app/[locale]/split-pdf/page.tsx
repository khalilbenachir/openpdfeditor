import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('split');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="split"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="split" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
