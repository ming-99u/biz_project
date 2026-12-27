import { Suspense } from "react";
import { enabledProviders } from "@/lib/auth";
import SignupForm from "./SignupForm";

export const metadata = { title: "회원가입" };

// 소셜 로그인 활성화 여부는 런타임 환경변수로 정해지므로 빌드 시점에 굳히지 않는다
export const dynamic = "force-dynamic";

export default function SignupPage() {
  const enabled = enabledProviders();
  return (
    <Suspense>
      <SignupForm enabled={enabled} />
    </Suspense>
  );
}
