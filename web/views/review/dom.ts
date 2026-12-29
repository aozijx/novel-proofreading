// 审阅视图 DOM 引用
import { requireElements } from "../../shared/dom.js";

export interface ReviewDom {
  view: HTMLElement;
  chapterKicker: HTMLElement;
  chapterTitle: HTMLElement;
  chapterPager: HTMLElement;
  eventList: HTMLElement;
  eventDetail: HTMLElement;
}

export function queryReviewDom(): ReviewDom {
  return requireElements<ReviewDom>({
    view: ".review-view",
    chapterKicker: "#chapter-kicker",
    chapterTitle: "#chapter-title",
    chapterPager: "#chapter-pager",
    eventList: "#event-list",
    eventDetail: "#event-detail",
  });
}
