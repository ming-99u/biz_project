import Link from "next/link";

export default function NotFound() {
  return (
    <div className="shell-narrow py-20 text-center">
      <p className="eyebrow">404</p>
      <h1 className="mt-2 text-[1.6rem] font-extrabold">찾는 화면이 없습니다</h1>
      <p className="mt-2 text-[14px] text-[var(--text-muted)]">
        주소가 바뀌었거나 공고가 마감되어 내려갔을 수 있습니다.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Link href="/" className="btn btn-primary">홈으로</Link>
        <Link href="/funds" className="btn btn-ghost">금리 비교표</Link>
        <Link href="/programs" className="btn btn-ghost">지원사업 공고</Link>
      </div>
    </div>
  );
}
