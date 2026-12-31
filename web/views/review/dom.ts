// 审阅视图 DOM 引用
import { requireElements } from "../../shared/dom.js";

export interface ReviewDom {
  view: HTMLElement;
  chapterKicker: HTMLElement;
  chapterTitle: HTMLElement;
  chapterPager: HTMLElement;
  tools: HTMLElement;
  eventList: HTMLElement;
  eventDetail: HTMLElement;
}

export function queryReviewDom(): ReviewDom {
  return requireElements<ReviewDom>({
    view: ".review-view",
    chapterKicker: "#chapter-kicker",
    chapterTitle: "#chapter-title",
    chapterPager: "#chapter-pager",
    tools: "#review-tools",
    eventList: "#event-list",
    eventDetail: "#event-detail",
  });
}
