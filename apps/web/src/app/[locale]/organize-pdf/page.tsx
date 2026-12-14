import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('organize');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="organize"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="organize" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
