import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { ArrowCounterClockwise, Warning } from '@phosphor-icons/react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { formatConvexError } from '../lib/format';

interface AppErrorBoundaryProps {
  children: ReactNode;
  scopeLabel?: string;
  resetKey?: string;
  onResetNavigate?: () => void;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    // Log structured context without ever exposing secrets
    console.error(`[Synko ErrorBoundary${this.props.scopeLabel ? `:${this.props.scopeLabel}` : ''}]`, error.message, info.componentStack);
  }

  override componentDidUpdate(prevProps: AppErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  override render() {
    if (!this.state.error) {
      return this.props.children;
    }

    const message = formatConvexError(
      this.state.error,
      'An unexpected error occurred while rendering this view.',
    );

    return (
      <Flex
        flex="1"
        minH="280px"
        p="28px"
        align="center"
        justify="center"
        bg="bg.canvas"
      >
        <Box
          w="100%"
          maxW="480px"
          p="20px"
          bg="bg.surface"
          border="1px solid"
          borderColor="danger.border"
          borderRadius="lg"
        >
          <VStack align="stretch" gap="12px">
            <HStack gap="8px" color="danger.fg">
              <Warning size={18} />
              <Text fontSize="15px" fontWeight="600" color="fg.default">
                {this.props.scopeLabel
                  ? `Couldn't load ${this.props.scopeLabel}`
                  : 'Something went wrong'}
              </Text>
            </HStack>

            <Box
              p="10px 12px"
              borderRadius="md"
              bg="danger.bg"
              border="1px solid"
              borderColor="danger.border"
            >
              <Text fontFamily="mono" fontSize="12px" color="danger.fg" wordBreak="break-word">
                {message}
              </Text>
            </Box>

            <HStack gap="8px" pt="2px">
              <Button
                size="xs"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                onClick={() => this.setState({ error: null })}
              >
                <ArrowCounterClockwise size={13} />
                Try Again
              </Button>
              {this.props.onResetNavigate ? (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    this.setState({ error: null });
                    this.props.onResetNavigate?.();
                  }}
                >
                  Back to Projects
                </Button>
              ) : (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => window.location.reload()}
                >
                  Reload Page
                </Button>
              )}
            </HStack>
          </VStack>
        </Box>
      </Flex>
    );
  }
}
