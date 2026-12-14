import { ToolPage } from '@/tools/defs';
import { ToolRoute, toolMetadata } from '@/site/toolRoute';

export const generateMetadata = toolMetadata('compress');

export default function Page({ params }: { params: Promise<{ locale: string }> }) {
  return (
    <ToolRoute
      params={params}
      id="compress"
      render={({ header, content, footer }) => (
        <>
          {header}
          <main id="main">
            <ToolPage id="compress" />
            {content}
          </main>
          {footer}
        </>
      )}
    />
  );
}
