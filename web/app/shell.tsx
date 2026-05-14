"use client";

import { Container, Title } from "@clickhouse/click-ui";
import styled from "styled-components";
import Sidebar from "./sidebar";

const Root = styled.div`
  display: grid;
  grid-template-columns: 240px 1fr;
  min-height: 100vh;
  background: ${({ theme }) => theme.click.global?.color?.background?.default ?? "#0b0e14"};
  color: ${({ theme }) => theme.click.global?.color?.text?.default ?? "#e6e6e6"};
`;

const SideCol = styled.aside`
  border-right: 1px solid
    ${({ theme }) => theme.click.global?.color?.stroke?.default ?? "#23262d"};
  padding: 16px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const Brand = styled.div`
  padding: 8px 12px 16px;
`;

const Main = styled.main`
  padding: 24px 32px;
  overflow-x: hidden;
`;

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <Root>
      <SideCol>
        <Brand>
          <Title type="h3">Anomaly Viewer</Title>
        </Brand>
        <Sidebar />
      </SideCol>
      <Main>
        <Container orientation="vertical" gap="md" fillHeight fillWidth>
          {children}
        </Container>
      </Main>
    </Root>
  );
}
