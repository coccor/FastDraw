// The address that opens a diagram from this page in the full editor. The diagram is in the link itself, so a new tab
// or a long press opens it too. Until the link is encoded, or where the browser cannot compress, the click hands the
// diagram over in this tab's storage instead.
import { useEffect, useState } from 'react';
import { encodeShared } from '../embed/share.ts';
import { docText, type Doc } from './doc.ts';

export function useEditorHref(d: Doc | null): { href: string; onClick?: () => void } {
  const text = d && docText(d), name = d?.name;
  const [link, setLink] = useState<{ text: string; name: string; data: string } | null>(null);
  useEffect(() => {
    if (text === null || name === undefined) return;
    let stale = false;
    encodeShared({ name, text }).then((data) => { if (!stale) setLink({ text, name, data }); }, () => { /* the click hands it over */ });
    return () => { stale = true; };
  }, [text, name]);
  if (text === null) return { href: 'edit/' };
  if (link && link.text === text && link.name === name) return { href: `edit/#fdraw=${link.data}` };
  return {
    href: 'edit/?from=site',
    onClick: () => { try { sessionStorage.setItem('fastdraw-from-site', JSON.stringify({ text, name })); } catch { /* the editor opens empty */ } },
  };
}
