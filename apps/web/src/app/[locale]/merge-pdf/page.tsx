import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('merge');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="merge"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="merge" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
