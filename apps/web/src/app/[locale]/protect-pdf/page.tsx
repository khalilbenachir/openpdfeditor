import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('protect');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="protect"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="protect" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
