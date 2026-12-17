import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Check, PencilSimple, Plus, Tag, Trash, X } from '@phosphor-icons/react';
import { LABEL_COLOR_PALETTE } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useState, type FormEvent } from 'react';
import { formatConvexError } from '../../lib/format';

interface LabelsSettingsSectionProps {
  organizationId: Id<'organizations'>;
  canWrite: boolean;
  canDelete: boolean;
}

export function LabelsSettingsSection({
  organizationId,
  canWrite,
  canDelete,
}: LabelsSettingsSectionProps) {
  const labels = useQuery(api.api.tasks.listLabels, { organizationId });
  const createLabel = useMutation(api.api.tasks.createLabel);
  const updateLabel = useMutation(api.api.tasks.updateLabel);
  const deleteLabel = useMutation(api.api.tasks.deleteLabel);

  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<string>(LABEL_COLOR_PALETTE[1]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<Id<'labels'> | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<string>(LABEL_COLOR_PALETTE[0]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !canWrite || creating) return;
    setError(null);
    setCreating(true);
    try {
      await createLabel({
        organizationId,
        name: newName.trim(),
        color: newColor,
      });
      setNewName('');
    } catch (err) {
      setError(formatConvexError(err, 'Failed to create label.'));
    } finally {
      setCreating(false);
    }
  };

  const handleSaveEdit = async (labelId: Id<'labels'>) => {
    if (!editName.trim()) return;
    setError(null);
    try {
      await updateLabel({
        organizationId,
        labelId,
        name: editName.trim(),
        color: editColor,
      });
      setEditingId(null);
    } catch (err) {
      setError(formatConvexError(err, 'Failed to update label.'));
    }
  };

  return (
    <Box
      p="18px"
      bg="bg.surface"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="md"
    >
      <HStack gap="7px" mb="4px">
        <Tag size={15} />
        <Text fontSize="14px" fontWeight="600">
          Workspace Labels ({labels?.length ?? 0})
        </Text>
      </HStack>
      <Text fontSize="13px" color="fg.secondary" mb="16px">
        Organize tasks across every project with shared tags. MCP agents can also filter and apply
        these labels automatically.
      </Text>

      {canWrite ? (
        <form onSubmit={(e) => void handleCreate(e)}>
          <Flex gap="10px" wrap="wrap" align="center" mb="14px">
            <Input
              maxW="240px"
              placeholder="New label name (e.g. bug)"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              disabled={creating}
            />
            <HStack gap="6px">
              {LABEL_COLOR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Select color ${hex}`}
                  onClick={() => setNewColor(hex)}
                  style={{
                    width: '18px',
                    height: '18px',
                    borderRadius: '9999px',
                    backgroundColor: hex,
                    border: 'none',
                    cursor: 'pointer',
                    outline:
                      newColor === hex ? '2px solid var(--chakra-colors-fg-default)' : 'none',
                    outlineOffset: '2px',
                  }}
                />
              ))}
            </HStack>
            <Button
              type="submit"
              size="sm"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              disabled={creating || !newName.trim()}
            >
              <Plus size={14} />
              Add Label
            </Button>
          </Flex>
        </form>
      ) : null}

      {error ? (
        <Text fontSize="12px" color="danger.fg" mb="10px">
          {error}
        </Text>
      ) : null}

      {!labels ? (
        <Text fontSize="12.5px" color="fg.muted">
          Loading labels…
        </Text>
      ) : labels.length === 0 ? (
        <Box
          p="20px"
          bg="bg.input"
          border="1px dashed"
          borderColor="border.default"
          borderRadius="md"
        >
          <Text fontSize="13px" color="fg.muted">
            No workspace labels yet. Add your first label above (e.g. `bug`, `feature`, `security`).
          </Text>
        </Box>
      ) : (
        <VStack
          align="stretch"
          bg="bg.input"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          gap="0"
        >
          {labels.map((lbl, idx, arr) => {
            const isEditing = editingId === lbl.id;
            return (
              <Flex
                key={lbl.id}
                minH="42px"
                px="12px"
                py="6px"
                align="center"
                justify="space-between"
                gap="10px"
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
              >
                {isEditing ? (
                  <Flex flex="1" align="center" gap="10px" wrap="wrap">
                    <Input
                      autoFocus
                      h="28px"
                      maxW="200px"
                      fontSize="12.5px"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSaveEdit(lbl.id);
                        } else if (e.key === 'Escape') {
                          setEditingId(null);
                        }
                      }}
                    />
                    <HStack gap="5px">
                      {LABEL_COLOR_PALETTE.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setEditColor(hex)}
                          style={{
                            width: '15px',
                            height: '15px',
                            borderRadius: '9999px',
                            backgroundColor: hex,
                            border: 'none',
                            cursor: 'pointer',
                            outline:
                              editColor === hex
                                ? '2px solid var(--chakra-colors-fg-default)'
                                : 'none',
                            outlineOffset: '1px',
                          }}
                        />
                      ))}
                    </HStack>
                    <HStack gap="4px">
                      <Button
                        size="xs"
                        bg="accent.solid"
                        color="#FFFFFF"
                        onClick={() => void handleSaveEdit(lbl.id)}
                      >
                        <Check size={12} />
                        Save
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => setEditingId(null)}>
                        <X size={12} />
                      </Button>
                    </HStack>
                  </Flex>
                ) : (
                  <>
                    <HStack gap="10px">
                      <HStack
                        px="9px"
                        h="24px"
                        gap="6px"
                        borderRadius="full"
                        bg="bg.surface"
                        border="1px solid"
                        borderColor="border.default"
                      >
                        <Box
                          w="8px"
                          h="8px"
                          borderRadius="full"
                          style={{ backgroundColor: lbl.color }}
                        />
                        <Text fontSize="12.5px" fontWeight="500">
                          {lbl.name}
                        </Text>
                      </HStack>
                      <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                        {lbl.color}
                      </Text>
                    </HStack>

                    <HStack gap="4px">
                      {canWrite ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          color="fg.secondary"
                          onClick={() => {
                            setEditingId(lbl.id);
                            setEditName(lbl.name);
                            setEditColor(lbl.color);
                          }}
                        >
                          <PencilSimple size={13} />
                          Edit
                        </Button>
                      ) : null}
                      {canDelete ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          color="danger.fg"
                          _hover={{ bg: 'danger.bg' }}
                          onClick={() => void deleteLabel({ organizationId, labelId: lbl.id })}
                        >
                          <Trash size={13} />
                        </Button>
                      ) : null}
                    </HStack>
                  </>
                )}
              </Flex>
            );
          })}
        </VStack>
      )}
    </Box>
  );
}
