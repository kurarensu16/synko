import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from '@convex-dev/auth/methods/username-password/react';
import { SECURITY_LIMITS } from '@synko/shared';
import { useState, type FormEvent } from 'react';
import { api } from '@convex/_generated/api';
import { Moon, Sun } from '@phosphor-icons/react';
import { SynkoMark } from '../../components/icons/SynkoLogo';
import { useColorMode } from '../../theme/ColorModeContext';

export function AuthScreen() {
  const { colorMode, toggleColorMode } = useColorMode();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const { signIn, pending: signingIn } = useSignInWithUsernamePassword(api.auth);
  const { signUp, pending: signingUp } = useSignUpWithUsernamePassword(api.auth);
  const pending = signingIn || signingUp;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'signup') {
      if (password.length < SECURITY_LIMITS.MIN_PASSWORD_LENGTH) {
        setError(
          `Password must be at least ${SECURITY_LIMITS.MIN_PASSWORD_LENGTH} characters.`,
        );
        return;
      }
      const res = await signUp({ username: username.trim(), password });
      if (res.status === 'complete') {
        try {
          window.localStorage.setItem('synko.pendingDisplayName', username.trim());
        } catch {
          // Ignore storage error
        }
        return;
      }

      switch (res.userError.error) {
        case 'USERNAME_TAKEN':
          setError('That username is already taken.');
          break;
        case 'USERNAME_TOO_SHORT':
          setError(`Username must be at least ${res.userError.minimumLength} characters.`);
          break;
        case 'USERNAME_TOO_LONG':
          setError(`Username must be at most ${res.userError.maximumLength} characters.`);
          break;
        case 'USERNAME_HAS_INVALID_CHARACTERS':
        case 'USERNAME_HAS_SURROUNDING_WHITESPACE':
          setError('Username contains invalid characters or whitespace.');
          break;
        case 'PASSWORD_TOO_SHORT':
          setError(`Password must be at least ${res.userError.minimumLength} characters.`);
          break;
        case 'PASSWORD_TOO_COMMON':
          setError('That password is too common. Please choose a stronger password.');
          break;
        default:
          setError('Could not create account. Please try again.');
      }
      return;
    }

    const res = await signIn({ username: username.trim(), password });
    if (res.status === 'complete') return;

    switch (res.userError.error) {
      case 'USER_NOT_FOUND':
      case 'INVALID_CREDENTIALS':
        // Generic error prevents username enumeration
        setError('Invalid username or password.');
        break;
      case 'RATE_LIMITED':
        setError(
          `Too many attempts. Retry in ${Math.ceil(res.userError.retryAfterMs / 1000)}s.`,
        );
        break;
      default:
        setError('Invalid username or password.');
    }
  };

  return (
    <Flex minH="100vh" bg="bg.canvas" align="center" justify="center" p="24px">
      <Box
        w="100%"
        maxW="410px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.default"
        borderRadius="md"
        p="28px"
      >
        <Flex justify="space-between" align="center" mb="16px">
          <HStack gap="8px">
            <SynkoMark size={18} />
            <Text fontWeight="600" fontSize="14px" letterSpacing="-0.01em">
              Synko
            </Text>
            <Text fontFamily="mono" fontSize="11px" color="fg.muted">
              CONTROL PLANE
            </Text>
          </HStack>
          <Button
            size="xs"
            variant="ghost"
            color="fg.secondary"
            onClick={toggleColorMode}
            title={`Switch to ${colorMode === 'dark' ? 'light' : 'dark'} mode`}
          >
            {colorMode === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </Button>
        </Flex>

        <Text fontSize="18px" fontWeight="600" letterSpacing="-0.02em" mb="4px">
          {mode === 'signin' ? 'Sign in to workspace' : 'Create developer account'}
        </Text>
        <Text fontSize="12.5px" color="fg.secondary" mb="20px">
          {mode === 'signin'
            ? 'Manage projects, docs, GitHub PRs, and MCP agent tokens.'
            : 'Starts with an isolated workspace and owner permissions.'}
        </Text>

        <form onSubmit={handleSubmit}>
          <VStack align="stretch" gap="12px">
            <Box>
              <Text fontSize="12px" fontWeight="500" color="fg.secondary" mb="5px">
                Username
              </Text>
              <Input
                id="username"
                name="username"
                type="text"
                autoComplete="username"
                placeholder="clarence"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                disabled={pending}
              />
            </Box>

            <Box>
              <Text fontSize="12px" fontWeight="500" color="fg.secondary" mb="5px">
                Password
              </Text>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                placeholder="Min 10 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={pending}
              />
            </Box>

            {error ? (
              <Box
                px="10px"
                py="8px"
                borderRadius="sm"
                bg="danger.bg"
                border="1px solid"
                borderColor="danger.border"
              >
                <Text fontSize="12px" color="danger.fg">
                  {error}
                </Text>
              </Box>
            ) : null}

            <Button
              type="submit"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              disabled={pending}
              mt="4px"
            >
              {pending
                ? mode === 'signin'
                  ? 'Signing in…'
                  : 'Creating account…'
                : mode === 'signin'
                  ? 'Sign in'
                  : 'Create account'}
            </Button>
          </VStack>
        </form>

        <Flex
          mt="18px"
          pt="14px"
          borderTop="1px solid"
          borderColor="border.subtle"
          justify="space-between"
          align="center"
        >
          <Text fontSize="12px" color="fg.muted">
            {mode === 'signin' ? 'New to Synko?' : 'Already have an account?'}
          </Text>
          <Button
            variant="ghost"
            size="xs"
            color="fg.default"
            _hover={{ bg: 'bg.surface.hover' }}
            onClick={() => {
              setError(null);
              setMode(mode === 'signin' ? 'signup' : 'signin');
            }}
          >
            {mode === 'signin' ? 'Create account' : 'Sign in'}
          </Button>
        </Flex>
      </Box>
    </Flex>
  );
}
