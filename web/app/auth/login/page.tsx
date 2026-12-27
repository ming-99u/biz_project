import { Suspense } from "react";
import { enabledProviders } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const metadata = { title: "로그인" };

// 소셜 로그인 활성화 여부는 런타임 환경변수로 정해지므로 빌드 시점에 굳히지 않는다
export const dynamic = "force-dynamic";

export default function LoginPage() {
  // 서버에서만 읽을 수 있는 환경변수로 어떤 소셜을 켤지 정한다
  const enabled = enabledProviders();
  return (
    <Suspense>
      <LoginForm enabled={enabled} />
    </Suspense>
  );
}
