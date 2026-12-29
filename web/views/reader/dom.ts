// 阅读视图 DOM 引用
import { requireElements } from "../../shared/dom.js";

export interface ReaderDom {
  view: HTMLElement;
  main: HTMLElement;
  chapterKicker: HTMLElement;
  chapterTitle: HTMLElement;
  chapterPager: HTMLElement;
  chapterPagerEnd: HTMLElement;
  content: HTMLElement;
  issues: HTMLElement;
  issuesView: HTMLElement;
  chapterEventCount: HTMLElement;
  chapterEvents: HTMLElement;
  inspector: HTMLElement;
  settingsPanel: HTMLElement;
}

export function queryReaderDom(): ReaderDom {
  return requireElements<ReaderDom>({
    view: ".reader-view",
    main: "#reader-main",
    chapterKicker: "#chapter-kicker",
    chapterTitle: "#chapter-title",
    chapterPager: "#chapter-pager",
    chapterPagerEnd: "#chapter-pager-end",
    content: "#reader-content",
    issues: "#issues-panel",
    issuesView: "#issues-view",
    chapterEventCount: "#chapter-event-count",
    chapterEvents: "#chapter-events",
    inspector: "#event-inspector",
    settingsPanel: "#reader-settings",
  });
}
