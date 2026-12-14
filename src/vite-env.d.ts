/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare module 'page-flip' {
  export class PageFlip {
    constructor(el: HTMLElement, settings: Record<string, unknown>);
    loadFromHTML(items: NodeListOf<HTMLElement> | HTMLElement[]): void;
    updateFromHtml(items: NodeListOf<HTMLElement> | HTMLElement[]): void;
    on(event: 'flip' | 'changeOrientation' | 'changeState' | 'init' | 'update', cb: (e: { data: any; object: PageFlip }) => void): PageFlip;
    flipNext(corner?: 'top' | 'bottom'): void;
    flipPrev(corner?: 'top' | 'bottom'): void;
    flip(page: number, corner?: 'top' | 'bottom'): void;
    turnToPage(page: number): void;
    getCurrentPageIndex(): number;
    getPageCount(): number;
    getOrientation(): 'portrait' | 'landscape';
    getRender(): { finishAnimation(): void };
    update(): void;
    destroy(): void;
  }
}
