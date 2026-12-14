import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('unlock');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="unlock"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="unlock" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
