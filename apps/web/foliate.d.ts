declare module 'foliate-js/epub.js' {
  export type Section = { id: string; resolveHref: (ref: string) => string };
  export type ChapterLink = { label: string; href: string | null; subitems?: ChapterLink[] };
  export class EPUB {
    constructor(loader: {
      loadText: (path: string) => Promise<string | null>;
      getSize: (path: string) => number | undefined;
    });
    init(): Promise<this>;
    sections: Section[];
    toc?: ChapterLink[];
    rendition: { layout?: string };
  }
}
