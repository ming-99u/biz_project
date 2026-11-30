/**
 * 직접 신청해 본 사람들 이야기 — 웹에 공개된 신청 후기를 우리 말로 정리한 경험 정보.
 *
 * 공식 사실(한도·자격)과 섞이지 않게 게시물 아래쪽 별도 섹션에 두고, 개인 경험이라는 점을 분명히 적는다.
 * 후기마다 **"웹 후기"** 라고 적는다 — 회원이 쓴 글처럼 보이게 하지 않는다(2026-11-30).
 * 어느 사이트의 글인지(사이트 이름·원문 링크)는 싣지 않는다.
 * 같은 후기가 후기 게시판(/community)에도 글 한 건으로 올라가 있다 — 상세의 회원 후기 칸
 * (CommunityProgramReviews)은 그 글을 빼고 보여 주므로 한 화면에 두 번 나오지 않는다.
 */
import type { ProgramReview } from "@/lib/programs";

/** 접힌 곳(Teaser)에서도 같은 섹션 제목을 쓴다 — ProgramReviews 와 문구가 어긋나지 않게 */
export function ReviewsTeaser({ reviews }: { reviews: ProgramReview[] }) {
  if (!reviews.length) return null;
  return (
    <section aria-label="웹 후기" className="mt-6">
      <div className="section-head">
        <h2>
          직접 신청해 본 사람들 이야기{" "}
          <span className="text-[12.5px] font-semibold text-[var(--accent-dark)]">{reviews.length}건</span>
        </h2>
      </div>
      <p className="text-[12.5px] text-[var(--text-subtle)]">
        걸린 기간, 막혔던 서류처럼 실제로 겪은 것을 웹 후기에서 정리했어요.
      </p>
    </section>
  );
}

export default function ProgramReviews({ reviews, name }: { reviews: ProgramReview[]; name: string }) {
  if (!reviews.length) return null;
  return (
    <section aria-labelledby="reviews" className="mt-8">
      <div className="section-head">
        <h2 id="reviews">직접 신청해 본 사람들 이야기</h2>
        <span className="text-[12.5px] font-semibold text-[var(--accent-dark)]">{reviews.length}건</span>
      </div>
      <p className="mt-1 text-[12.5px] text-[var(--text-subtle)]">
        {name} 신청 경험을 웹에 올린 후기에서 정리했어요. 개인 경험이라 지역·시기·상황에 따라 다를 수 있어요.
      </p>
      <ul className="mt-3 grid gap-2">
        {reviews.map((review) => (
          <li key={review.url} className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3">
            {review.headline ? <p className="text-[13.5px] font-bold">{review.headline}</p> : null}
            <p className="mt-1 whitespace-pre-line text-[13.5px] leading-relaxed text-[var(--text)]">{review.summary}</p>
            <p className="mt-1.5 text-[12px] text-[var(--text-subtle)]">웹 후기 · {review.date.replace("-", ".")}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
