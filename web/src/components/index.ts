// Tibyan component library (design spec §3). M2a: C-01 … C-19. M2b: C-20 … C-37 below.
export { Icon, Spinner, MaajimMark, ArchPlay, ArchIllustration, type IconComponent } from './Icon'
export { Button, IconButton, LinkButton, type ButtonProps, type ButtonVariant, type ButtonSize, type IconButtonProps } from './Button' // C-01, C-02
export { BottomTabBar, TopAppBar, NAV_ITEMS, type NavItem } from './nav' // C-03, C-04
export { SearchField, SuggestionGroup } from './SearchField' // C-05
export { FilterChip, TopicChip, LanguageChip, RemovableChip } from './Chip' // C-06
export { SegmentedControl, Tabs, type TabItem } from './Tabs' // C-07
export { LectureCard, type LectureCardData, type LectureCardLabels } from './LectureCard' // C-08
export { LiveLabel, NextLabel, ExampleBadge, StatusBadge, type LectureStatus, type TrackStatus } from './badges' // C-09, C-10, C-11
export { TextField, TextArea, Select, Checkbox, Radio, Switch, Slider } from './forms' // C-12
export { BottomSheet, ConfirmDialog } from './Dialog' // C-13, C-14
export { ToastProvider, useToast, type ToastOptions } from './Toast' // C-15
export { Banner, type BannerKind } from './Banner' // C-16
export { Skeleton, ContentSkeleton, EmptyState, ErrorState } from './feedback' // C-17, C-18, C-19
export { Logo, LogoSymbol } from './brand/Logo'
export { ArchMask } from './brand/ArchMask'
// M2b: C-20 … C-37
export { MiniPlayer, PlayerControls, TranslationStatus, type MiniPlayerProps, type PlayerControlsProps, type TranslationState } from './player' // C-20, C-21, C-22 (policy note in player.tsx), §6.7
export { CitationChip, ZubdaCard, QuranBlock, citationHref, type Citation, type ZubdaPoint, type ZubdaLabels } from './citations' // C-23, C-24, C-25
export { DataTable, Pagination, LoadMore, pageWindow, type Column, type Sort } from './table' // C-26, C-36
export { PipelineStepper, PIPELINE_STEPS, UploadDropzone, LanguageTrackRow, LanguageTrackTable, SPEAKER_LABELS, speakerLabel, type PipelineStep, type StepState, type UploadState, type LanguageTrack } from './admin' // C-27, C-28, C-30
export { ChartCard, ChartLegend, BarChart, LineChart, ColumnChart, Heatmap, SEQ, downloadCsv, type ChartTable, type ChartLabels, type BarDatum, type LinePoint, type ColumnDatum } from './charts' // C-29
export { TranscriptLine } from './transcript' // C-31
export { UserBubble, AssistantBubble, TypingIndicator, ScopeChip, MAAJEM_AR, type AssistantKind, type MaajemLabels, type ScopeLabels } from './maajem' // C-32, C-33
export { DateTime, ThemeControl, LanguageList, UI_LANGUAGES, type UiLanguage } from './locale' // C-34, C-35
export { CommandMenu, useCommandShortcut, type Command, type CommandGroup } from './CommandMenu' // C-37
