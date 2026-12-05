"use client";

/**
 * 상세 페이지가 그려지다 실패했을 때 보여 주는 화면 (2026-12-05).
 *
 * 2026-12-05 아침, 프리렌더 밖의 공고 상세가 간헐적으로 500(`Internal Server Error`)을 냈다.
 * 원인을 좁히는 동안에도 사장님이 흰 화면 대신 다음 갈 곳을 볼 수 있게 둔다.
 */
import Link from "next/link";
import { useEffect } from "react";

export default function ProgramDetailError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // 브라우저 콘솔에만 남긴다 — 화면에는 오류 문구를 그대로 내보내지 않는다
    console.error(error);
  }, [error]);

  return (
    <div className="shell py-10">
      <h1 className="text-[clamp(1.4rem,3vw,1.8rem)] font-extrabold tracking-[-0.03em]">
        공고를 불러오지 못했어요
      </h1>
      <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-muted)]">
        잠시 뒤 다시 열면 대부분 정상으로 돌아옵니다. 계속 안 되면 지금 신청 가능한 공고 목록에서 찾아보세요.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={reset} className="btn btn-primary h-10 px-4 text-[14px]">
          다시 시도
        </button>
        <Link href="/open" className="btn btn-ghost h-10 px-4 text-[14px]">
          지금 신청 가능한 공고
        </Link>
        <Link href="/programs" className="btn btn-ghost h-10 px-4 text-[14px]">
          공고 검색
        </Link>
      </div>
    </div>
  );
}
