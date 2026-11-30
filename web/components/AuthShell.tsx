import Link from "next/link";
import { VStack } from "@astryxdesign/core/VStack";
import { Card } from "@astryxdesign/core/Card";
import { Text } from "@astryxdesign/core/Text";
import { SITE_MARK, SITE_NAME } from "@/lib/site";

/** 로그인·가입·비밀번호 찾기·재설정이 같이 쓰는 틀 — 로고, 한 줄 안내, 카드 */
export default function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <VStack align="center" padding={4} minHeight="80vh" justify="center">
      <VStack gap={6} width="100%" maxWidth={384}>
        <VStack gap={3} align="center">
          <Link href="/" className="inline-flex items-center gap-2" aria-label={`${SITE_NAME} 홈`}>
            <span className="brand-mark" aria-hidden="true">
              {SITE_MARK}
              <span />
            </span>
            <Text size="lg" weight="semibold">{SITE_NAME}</Text>
          </Link>
          <Text as="h1" color="secondary">{title}</Text>
        </VStack>
        <Card elevation="low" padding={6}>
          <VStack gap={5}>{children}</VStack>
        </Card>
      </VStack>
    </VStack>
  );
}
