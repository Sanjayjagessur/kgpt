export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17";
  };
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      ai_calls: {
        Row: {
          cache_read_tokens: number;
          cache_write_tokens: number;
          cost_usd: number;
          created_at: string;
          duration_ms: number;
          first_text_ms: number | null;
          id: number;
          input_tokens: number;
          kind: string;
          model: string;
          outcome: string;
          output_tokens: number;
        };
        ComputedFields: never;
        Insert: {
          cache_read_tokens?: number;
          cache_write_tokens?: number;
          cost_usd?: number;
          created_at?: string;
          duration_ms?: number;
          first_text_ms?: number | null;
          id?: never;
          input_tokens?: number;
          kind: string;
          model: string;
          outcome: string;
          output_tokens?: number;
        };
        Update: {
          cache_read_tokens?: number;
          cache_write_tokens?: number;
          cost_usd?: number;
          created_at?: string;
          duration_ms?: number;
          first_text_ms?: number | null;
          id?: never;
          input_tokens?: number;
          kind?: string;
          model?: string;
          outcome?: string;
          output_tokens?: number;
        };
        Relationships: [];
      };
      ai_usage: {
        Row: {
          requests: number;
          user_id: string;
          window_start: string;
        };
        ComputedFields: never;
        Insert: {
          requests?: number;
          user_id: string;
          window_start: string;
        };
        Update: {
          requests?: number;
          user_id?: string;
          window_start?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ai_usage_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          created_at: string;
          details: NonNullable<Json>;
          id: number;
          target_id: string | null;
          target_type: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          id?: never;
          target_id?: string | null;
          target_type: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          created_at?: string;
          details?: NonNullable<Json>;
          id?: never;
          target_id?: string | null;
          target_type?: string;
        };
        Relationships: [];
      };
      bookmarks: {
        Row: {
          created_at: string;
          id: number;
          kind: Database["public"]["Enums"]["bookmark_kind"];
          label: string;
          ref_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: never;
          kind: Database["public"]["Enums"]["bookmark_kind"];
          label?: string;
          ref_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: never;
          kind?: Database["public"]["Enums"]["bookmark_kind"];
          label?: string;
          ref_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bookmarks_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_messages: {
        Row: {
          attachments: NonNullable<Json>;
          chat_id: string;
          content: string;
          created_at: string;
          id: number;
          mode: Database["public"]["Enums"]["chat_mode"];
          role: Database["public"]["Enums"]["chat_role"];
          unit_id: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          attachments?: NonNullable<Json>;
          chat_id: string;
          content: string;
          created_at?: string;
          id?: never;
          mode?: Database["public"]["Enums"]["chat_mode"];
          role: Database["public"]["Enums"]["chat_role"];
          unit_id?: string | null;
          user_id: string;
        };
        Update: {
          attachments?: NonNullable<Json>;
          chat_id?: string;
          content?: string;
          created_at?: string;
          id?: never;
          mode?: Database["public"]["Enums"]["chat_mode"];
          role?: Database["public"]["Enums"]["chat_role"];
          unit_id?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_messages_chat_id_fkey";
            columns: ["chat_id"];
            isOneToOne: false;
            referencedRelation: "chats";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_messages_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_messages_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      chats: {
        Row: {
          created_at: string;
          id: string;
          mode: Database["public"]["Enums"]["chat_mode"];
          subject_id: string | null;
          title: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          mode?: Database["public"]["Enums"]["chat_mode"];
          subject_id?: string | null;
          title?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          mode?: Database["public"]["Enums"]["chat_mode"];
          subject_id?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chats_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chats_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      check_attempts: {
        Row: {
          answers: NonNullable<Json>;
          completed_at: string | null;
          created_at: string;
          id: number;
          locale: Database["public"]["Enums"]["locale_code"];
          questions: NonNullable<Json>;
          result: Json | null;
          unit_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          answers?: NonNullable<Json>;
          completed_at?: string | null;
          created_at?: string;
          id?: never;
          locale: Database["public"]["Enums"]["locale_code"];
          questions: NonNullable<Json>;
          result?: Json | null;
          unit_id: string;
          user_id: string;
        };
        Update: {
          answers?: NonNullable<Json>;
          completed_at?: string | null;
          created_at?: string;
          id?: never;
          locale?: Database["public"]["Enums"]["locale_code"];
          questions?: NonNullable<Json>;
          result?: Json | null;
          unit_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "check_attempts_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "check_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      class_members: {
        Row: {
          class_id: string;
          joined_at: string;
          student_id: string;
        };
        ComputedFields: never;
        Insert: {
          class_id: string;
          joined_at?: string;
          student_id: string;
        };
        Update: {
          class_id?: string;
          joined_at?: string;
          student_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "class_members_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "class_members_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      classes: {
        Row: {
          academic_year: number;
          archived_at: string | null;
          created_at: string;
          grade: number;
          id: string;
          join_code: string;
          name: string;
          school_id: string;
          subject_id: string;
          teacher_id: string;
        };
        ComputedFields: never;
        Insert: {
          academic_year: number;
          archived_at?: string | null;
          created_at?: string;
          grade: number;
          id?: string;
          join_code: string;
          name: string;
          school_id: string;
          subject_id: string;
          teacher_id: string;
        };
        Update: {
          academic_year?: number;
          archived_at?: string | null;
          created_at?: string;
          grade?: number;
          id?: string;
          join_code?: string;
          name?: string;
          school_id?: string;
          subject_id?: string;
          teacher_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "classes_school_id_fkey";
            columns: ["school_id"];
            isOneToOne: false;
            referencedRelation: "schools";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "classes_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "classes_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      exam_attempts: {
        Row: {
          answer: string;
          awarded_marks: number;
          created_at: string;
          feedback: NonNullable<Json>;
          id: number;
          question_id: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          answer: string;
          awarded_marks: number;
          created_at?: string;
          feedback: NonNullable<Json>;
          id?: never;
          question_id: number;
          user_id: string;
        };
        Update: {
          answer?: string;
          awarded_marks?: number;
          created_at?: string;
          feedback?: NonNullable<Json>;
          id?: never;
          question_id?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "exam_attempts_question_id_fkey";
            columns: ["question_id"];
            isOneToOne: false;
            referencedRelation: "exam_questions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exam_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      exam_questions: {
        Row: {
          created_at: string;
          id: number;
          locale: Database["public"]["Enums"]["locale_code"];
          mark_scheme: NonNullable<Json>;
          marks: number;
          model_answer: string;
          position: number;
          prompt: string;
          unit_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: never;
          locale: Database["public"]["Enums"]["locale_code"];
          mark_scheme: NonNullable<Json>;
          marks: number;
          model_answer?: string;
          position?: number;
          prompt: string;
          unit_id: string;
        };
        Update: {
          created_at?: string;
          id?: never;
          locale?: Database["public"]["Enums"]["locale_code"];
          mark_scheme?: NonNullable<Json>;
          marks?: number;
          model_answer?: string;
          position?: number;
          prompt?: string;
          unit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "exam_questions_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      flashcards: {
        Row: {
          back: string;
          created_at: string;
          deck_position: number | null;
          due_on: string;
          ease: number;
          front: string;
          id: number;
          interval_days: number;
          last_reviewed_at: string | null;
          repetitions: number;
          unit_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          back: string;
          created_at?: string;
          deck_position?: number | null;
          due_on?: string;
          ease?: number;
          front: string;
          id?: never;
          interval_days?: number;
          last_reviewed_at?: string | null;
          repetitions?: number;
          unit_id: string;
          user_id: string;
        };
        Update: {
          back?: string;
          created_at?: string;
          deck_position?: number | null;
          due_on?: string;
          ease?: number;
          front?: string;
          id?: never;
          interval_days?: number;
          last_reviewed_at?: string | null;
          repetitions?: number;
          unit_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "flashcards_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "flashcards_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lesson_content: {
        Row: {
          content: NonNullable<Json>;
          generated_at: string;
          lesson_id: string;
          locale: Database["public"]["Enums"]["locale_code"];
          model: string;
        };
        ComputedFields: never;
        Insert: {
          content: NonNullable<Json>;
          generated_at?: string;
          lesson_id: string;
          locale: Database["public"]["Enums"]["locale_code"];
          model: string;
        };
        Update: {
          content?: NonNullable<Json>;
          generated_at?: string;
          lesson_id?: string;
          locale?: Database["public"]["Enums"]["locale_code"];
          model?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_content_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
        ];
      };
      lesson_progress: {
        Row: {
          best_score: number | null;
          completed_at: string | null;
          last_viewed_at: string;
          lesson_id: string;
          status: Database["public"]["Enums"]["lesson_status"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          best_score?: number | null;
          completed_at?: string | null;
          last_viewed_at?: string;
          lesson_id: string;
          status?: Database["public"]["Enums"]["lesson_status"];
          user_id: string;
        };
        Update: {
          best_score?: number | null;
          completed_at?: string | null;
          last_viewed_at?: string;
          lesson_id?: string;
          status?: Database["public"]["Enums"]["lesson_status"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_progress_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_progress_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lesson_views: {
        Row: {
          id: number;
          lesson_id: string;
          user_id: string;
          viewed_at: string;
        };
        ComputedFields: never;
        Insert: {
          id?: never;
          lesson_id: string;
          user_id: string;
          viewed_at?: string;
        };
        Update: {
          id?: never;
          lesson_id?: string;
          user_id?: string;
          viewed_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lesson_views_lesson_id_fkey";
            columns: ["lesson_id"];
            isOneToOne: false;
            referencedRelation: "lessons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "lesson_views_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      lessons: {
        Row: {
          id: string;
          objectives: NonNullable<Json>;
          position: number;
          title: NonNullable<Json>;
          unit_id: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          objectives?: NonNullable<Json>;
          position: number;
          title: NonNullable<Json>;
          unit_id: string;
        };
        Update: {
          id?: string;
          objectives?: NonNullable<Json>;
          position?: number;
          title?: NonNullable<Json>;
          unit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "lessons_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      mock_attempts: {
        Row: {
          answers: NonNullable<Json>;
          created_at: string;
          deadline_at: string | null;
          grade: number | null;
          id: string;
          marking_started_at: string | null;
          mode: string;
          paper_id: string | null;
          remark_used: boolean;
          result: Json | null;
          started_at: string | null;
          status: string;
          submitted_at: string | null;
          total: number | null;
          uploads: NonNullable<Json>;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          answers?: NonNullable<Json>;
          created_at?: string;
          deadline_at?: string | null;
          grade?: number | null;
          id?: string;
          marking_started_at?: string | null;
          mode: string;
          paper_id?: string | null;
          remark_used?: boolean;
          result?: Json | null;
          started_at?: string | null;
          status?: string;
          submitted_at?: string | null;
          total?: number | null;
          uploads?: NonNullable<Json>;
          user_id: string;
        };
        Update: {
          answers?: NonNullable<Json>;
          created_at?: string;
          deadline_at?: string | null;
          grade?: number | null;
          id?: string;
          marking_started_at?: string | null;
          mode?: string;
          paper_id?: string | null;
          remark_used?: boolean;
          result?: Json | null;
          started_at?: string | null;
          status?: string;
          submitted_at?: string | null;
          total?: number | null;
          uploads?: NonNullable<Json>;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "mock_attempts_paper_id_fkey";
            columns: ["paper_id"];
            isOneToOne: false;
            referencedRelation: "mock_papers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "mock_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      mock_papers: {
        Row: {
          content: NonNullable<Json>;
          created_at: string;
          grade: number;
          id: string;
          model: string;
          subject_id: string;
        };
        ComputedFields: never;
        Insert: {
          content: NonNullable<Json>;
          created_at?: string;
          grade: number;
          id?: string;
          model: string;
          subject_id: string;
        };
        Update: {
          content?: NonNullable<Json>;
          created_at?: string;
          grade?: number;
          id?: string;
          model?: string;
          subject_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "mock_papers_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
        ];
      };
      moderation_events: {
        Row: {
          category: string;
          created_at: string;
          direction: string;
          id: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          category: string;
          created_at?: string;
          direction: string;
          id?: never;
          user_id: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          direction?: string;
          id?: never;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "moderation_events_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      notes: {
        Row: {
          body: string;
          created_at: string;
          id: string;
          source: NonNullable<Json>;
          subject_id: string | null;
          title: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          body?: string;
          created_at?: string;
          id?: string;
          source?: NonNullable<Json>;
          subject_id?: string | null;
          title?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          id?: string;
          source?: NonNullable<Json>;
          subject_id?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "notes_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "notes_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      parent_consents: {
        Row: {
          consented_at: string;
          id: string;
          invite_id: string | null;
          parent_link_id: string | null;
          parent_name: string;
          student_id: string;
          terms_version: string;
        };
        ComputedFields: never;
        Insert: {
          consented_at?: string;
          id?: string;
          invite_id?: string | null;
          parent_link_id?: string | null;
          parent_name: string;
          student_id: string;
          terms_version: string;
        };
        Update: {
          consented_at?: string;
          id?: string;
          invite_id?: string | null;
          parent_link_id?: string | null;
          parent_name?: string;
          student_id?: string;
          terms_version?: string;
        };
        Relationships: [
          {
            foreignKeyName: "parent_consents_invite_id_fkey";
            columns: ["invite_id"];
            isOneToOne: false;
            referencedRelation: "parent_invites";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "parent_consents_parent_link_id_fkey";
            columns: ["parent_link_id"];
            isOneToOne: false;
            referencedRelation: "parent_links";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "parent_consents_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      parent_invites: {
        Row: {
          created_at: string;
          expires_at: string;
          id: string;
          student_id: string;
          token_hash: string;
          used_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          expires_at?: string;
          id?: string;
          student_id: string;
          token_hash: string;
          used_at?: string | null;
        };
        Update: {
          created_at?: string;
          expires_at?: string;
          id?: string;
          student_id?: string;
          token_hash?: string;
          used_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "parent_invites_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      parent_links: {
        Row: {
          created_at: string;
          id: string;
          replaced_at: string | null;
          student_id: string;
          token: string;
          token_hash: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          replaced_at?: string | null;
          student_id: string;
          token: string;
          token_hash: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          replaced_at?: string | null;
          student_id?: string;
          token?: string;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "parent_links_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      practice_assignments: {
        Row: {
          class_id: string;
          completed_at: string | null;
          created_at: string;
          id: number;
          quiz_attempt_id: number | null;
          score: number | null;
          student_id: string;
          unit_id: string;
        };
        ComputedFields: never;
        Insert: {
          class_id: string;
          completed_at?: string | null;
          created_at?: string;
          id?: never;
          quiz_attempt_id?: number | null;
          score?: number | null;
          student_id: string;
          unit_id: string;
        };
        Update: {
          class_id?: string;
          completed_at?: string | null;
          created_at?: string;
          id?: never;
          quiz_attempt_id?: number | null;
          score?: number | null;
          student_id?: string;
          unit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "practice_assignments_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_assignments_quiz_attempt_id_fkey";
            columns: ["quiz_attempt_id"];
            isOneToOne: false;
            referencedRelation: "quiz_attempts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_assignments_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_assignments_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string | null;
          grade: number | null;
          id: string;
          onboarded_at: string | null;
          role: Database["public"]["Enums"]["user_role"];
          school_id: string | null;
          school_status: string | null;
          trial_ends_at: string;
          tutor_locale: Database["public"]["Enums"]["locale_code"];
          ui_locale: Database["public"]["Enums"]["locale_code"];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          display_name?: string | null;
          grade?: number | null;
          id: string;
          onboarded_at?: string | null;
          role?: Database["public"]["Enums"]["user_role"];
          school_id?: string | null;
          school_status?: string | null;
          trial_ends_at?: string;
          tutor_locale?: Database["public"]["Enums"]["locale_code"];
          ui_locale?: Database["public"]["Enums"]["locale_code"];
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          display_name?: string | null;
          grade?: number | null;
          id?: string;
          onboarded_at?: string | null;
          role?: Database["public"]["Enums"]["user_role"];
          school_id?: string | null;
          school_status?: string | null;
          trial_ends_at?: string;
          tutor_locale?: Database["public"]["Enums"]["locale_code"];
          ui_locale?: Database["public"]["Enums"]["locale_code"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_school_id_fkey";
            columns: ["school_id"];
            isOneToOne: false;
            referencedRelation: "schools";
            referencedColumns: ["id"];
          },
        ];
      };
      quiz_attempts: {
        Row: {
          answers: NonNullable<Json>;
          completed_at: string | null;
          created_at: string;
          id: number;
          locale: Database["public"]["Enums"]["locale_code"] | null;
          questions: NonNullable<Json>;
          score: number | null;
          unit_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          answers?: NonNullable<Json>;
          completed_at?: string | null;
          created_at?: string;
          id?: never;
          locale?: Database["public"]["Enums"]["locale_code"] | null;
          questions: NonNullable<Json>;
          score?: number | null;
          unit_id: string;
          user_id: string;
        };
        Update: {
          answers?: NonNullable<Json>;
          completed_at?: string | null;
          created_at?: string;
          id?: never;
          locale?: Database["public"]["Enums"]["locale_code"] | null;
          questions?: NonNullable<Json>;
          score?: number | null;
          unit_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quiz_attempts_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quiz_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      schools: {
        Row: {
          created_at: string;
          id: string;
          is_placeholder: boolean;
          name: string;
          school_type: string;
          zone: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_placeholder?: boolean;
          name: string;
          school_type: string;
          zone: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_placeholder?: boolean;
          name?: string;
          school_type?: string;
          zone?: string;
        };
        Relationships: [];
      };
      student_exams: {
        Row: {
          created_at: string;
          exam_date: string;
          id: string;
          label: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          exam_date: string;
          id?: string;
          label: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          exam_date?: string;
          id?: string;
          label?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_exams_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      student_subjects: {
        Row: {
          created_at: string;
          subject_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          subject_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          subject_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "student_subjects_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "student_subjects_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      study_days: {
        Row: {
          day: string;
          seconds: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          day: string;
          seconds?: number;
          user_id: string;
        };
        Update: {
          day?: string;
          seconds?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "study_days_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      subject_grades: {
        Row: {
          grade: number;
          subject_id: string;
        };
        ComputedFields: never;
        Insert: {
          grade: number;
          subject_id: string;
        };
        Update: {
          grade?: number;
          subject_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subject_grades_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
        ];
      };
      subjects: {
        Row: {
          id: string;
          sort: number;
        };
        ComputedFields: never;
        Insert: {
          id: string;
          sort?: number;
        };
        Update: {
          id?: string;
          sort?: number;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          cancel_at: string | null;
          consent_id: string | null;
          current_period_end: string | null;
          last_event_at: string;
          plan: Database["public"]["Enums"]["billing_plan"] | null;
          provider: string;
          provider_customer_id: string | null;
          provider_subscription_id: string;
          status: Database["public"]["Enums"]["subscription_status"];
          student_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          cancel_at?: string | null;
          consent_id?: string | null;
          current_period_end?: string | null;
          last_event_at: string;
          plan?: Database["public"]["Enums"]["billing_plan"] | null;
          provider?: string;
          provider_customer_id?: string | null;
          provider_subscription_id: string;
          status: Database["public"]["Enums"]["subscription_status"];
          student_id: string;
          updated_at?: string;
        };
        Update: {
          cancel_at?: string | null;
          consent_id?: string | null;
          current_period_end?: string | null;
          last_event_at?: string;
          plan?: Database["public"]["Enums"]["billing_plan"] | null;
          provider?: string;
          provider_customer_id?: string | null;
          provider_subscription_id?: string;
          status?: Database["public"]["Enums"]["subscription_status"];
          student_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subscriptions_consent_id_fkey";
            columns: ["consent_id"];
            isOneToOne: false;
            referencedRelation: "parent_consents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "subscriptions_student_id_fkey";
            columns: ["student_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      syllabus_chunks: {
        Row: {
          content: string;
          document_id: string;
          embedding: string | null;
          fts: unknown;
          grade_max: number;
          grade_min: number;
          heading: string;
          id: number;
          locale: Database["public"]["Enums"]["locale_code"];
          position: number;
          source: Database["public"]["Enums"]["syllabus_source"];
          subject_id: string;
          unit_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          content: string;
          document_id: string;
          embedding?: string | null;
          fts?: never;
          grade_max: number;
          grade_min: number;
          heading?: string;
          id?: never;
          locale: Database["public"]["Enums"]["locale_code"];
          position: number;
          source: Database["public"]["Enums"]["syllabus_source"];
          subject_id: string;
          unit_id?: string | null;
        };
        Update: {
          content?: string;
          document_id?: string;
          embedding?: string | null;
          fts?: never;
          grade_max?: number;
          grade_min?: number;
          heading?: string;
          id?: never;
          locale?: Database["public"]["Enums"]["locale_code"];
          position?: number;
          source?: Database["public"]["Enums"]["syllabus_source"];
          subject_id?: string;
          unit_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "syllabus_chunks_document_id_fkey";
            columns: ["document_id"];
            isOneToOne: false;
            referencedRelation: "syllabus_documents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "syllabus_chunks_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "syllabus_chunks_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      syllabus_documents: {
        Row: {
          created_at: string;
          grade_max: number;
          grade_min: number;
          id: string;
          licence: string | null;
          locale: Database["public"]["Enums"]["locale_code"];
          publisher: string | null;
          slug: string;
          source: Database["public"]["Enums"]["syllabus_source"];
          subject_id: string;
          title: string;
          updated_at: string;
          url: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          grade_max: number;
          grade_min: number;
          id?: string;
          licence?: string | null;
          locale: Database["public"]["Enums"]["locale_code"];
          publisher?: string | null;
          slug: string;
          source: Database["public"]["Enums"]["syllabus_source"];
          subject_id: string;
          title: string;
          updated_at?: string;
          url?: string | null;
        };
        Update: {
          created_at?: string;
          grade_max?: number;
          grade_min?: number;
          id?: string;
          licence?: string | null;
          locale?: Database["public"]["Enums"]["locale_code"];
          publisher?: string | null;
          slug?: string;
          source?: Database["public"]["Enums"]["syllabus_source"];
          subject_id?: string;
          title?: string;
          updated_at?: string;
          url?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "syllabus_documents_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
        ];
      };
      teacher_applications: {
        Row: {
          created_at: string;
          decided_at: string | null;
          decided_by: string | null;
          decision_reason: string | null;
          full_name: string;
          id: string;
          note: string | null;
          school_id: string;
          staff_number: string | null;
          status: Database["public"]["Enums"]["application_status"];
          subjects: string[];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          full_name: string;
          id?: string;
          note?: string | null;
          school_id: string;
          staff_number?: string | null;
          status?: Database["public"]["Enums"]["application_status"];
          subjects: string[];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_reason?: string | null;
          full_name?: string;
          id?: string;
          note?: string | null;
          school_id?: string;
          staff_number?: string | null;
          status?: Database["public"]["Enums"]["application_status"];
          subjects?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "teacher_applications_school_id_fkey";
            columns: ["school_id"];
            isOneToOne: false;
            referencedRelation: "schools";
            referencedColumns: ["id"];
          },
        ];
      };
      teacher_resources: {
        Row: {
          class_id: string | null;
          content: Json | null;
          created_at: string;
          grade: number;
          id: string;
          kind: string;
          options: NonNullable<Json>;
          status: string;
          subject_id: string;
          teacher_id: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          class_id?: string | null;
          content?: Json | null;
          created_at?: string;
          grade: number;
          id?: string;
          kind: string;
          options?: NonNullable<Json>;
          status?: string;
          subject_id: string;
          teacher_id: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          class_id?: string | null;
          content?: Json | null;
          created_at?: string;
          grade?: number;
          id?: string;
          kind?: string;
          options?: NonNullable<Json>;
          status?: string;
          subject_id?: string;
          teacher_id?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "teacher_resources_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teacher_resources_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "teacher_resources_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      topic_mastery: {
        Row: {
          level: Database["public"]["Enums"]["mastery_level"];
          score: number;
          unit_id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          level?: Database["public"]["Enums"]["mastery_level"];
          score?: number;
          unit_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          level?: Database["public"]["Enums"]["mastery_level"];
          score?: number;
          unit_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "topic_mastery_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "topic_mastery_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      unit_checks: {
        Row: {
          content: NonNullable<Json>;
          generated_at: string;
          locale: Database["public"]["Enums"]["locale_code"];
          model: string;
          unit_id: string;
        };
        ComputedFields: never;
        Insert: {
          content: NonNullable<Json>;
          generated_at?: string;
          locale: Database["public"]["Enums"]["locale_code"];
          model: string;
          unit_id: string;
        };
        Update: {
          content?: NonNullable<Json>;
          generated_at?: string;
          locale?: Database["public"]["Enums"]["locale_code"];
          model?: string;
          unit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "unit_checks_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      unit_revision_content: {
        Row: {
          content: NonNullable<Json>;
          generated_at: string;
          kind: Database["public"]["Enums"]["revision_kind"];
          locale: Database["public"]["Enums"]["locale_code"];
          model: string;
          unit_id: string;
        };
        ComputedFields: never;
        Insert: {
          content: NonNullable<Json>;
          generated_at?: string;
          kind: Database["public"]["Enums"]["revision_kind"];
          locale: Database["public"]["Enums"]["locale_code"];
          model: string;
          unit_id: string;
        };
        Update: {
          content?: NonNullable<Json>;
          generated_at?: string;
          kind?: Database["public"]["Enums"]["revision_kind"];
          locale?: Database["public"]["Enums"]["locale_code"];
          model?: string;
          unit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "unit_revision_content_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      unit_summaries: {
        Row: {
          content: NonNullable<Json>;
          generated_at: string;
          locale: Database["public"]["Enums"]["locale_code"];
          model: string;
          unit_id: string;
        };
        ComputedFields: never;
        Insert: {
          content: NonNullable<Json>;
          generated_at?: string;
          locale: Database["public"]["Enums"]["locale_code"];
          model: string;
          unit_id: string;
        };
        Update: {
          content?: NonNullable<Json>;
          generated_at?: string;
          locale?: Database["public"]["Enums"]["locale_code"];
          model?: string;
          unit_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "unit_summaries_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
        ];
      };
      units: {
        Row: {
          grade: number;
          id: string;
          position: number;
          subject_id: string;
          summary: NonNullable<Json>;
          title: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          grade: number;
          id?: string;
          position: number;
          subject_id: string;
          summary?: NonNullable<Json>;
          title: NonNullable<Json>;
        };
        Update: {
          grade?: number;
          id?: string;
          position?: number;
          subject_id?: string;
          summary?: NonNullable<Json>;
          title?: NonNullable<Json>;
        };
        Relationships: [
          {
            foreignKeyName: "units_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
        ];
      };
      usd_rates: {
        Row: {
          id: number;
          set_at: string;
          usd_to_mur: number;
        };
        ComputedFields: never;
        Insert: {
          id?: never;
          set_at?: string;
          usd_to_mur: number;
        };
        Update: {
          id?: never;
          set_at?: string;
          usd_to_mur?: number;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      apply_subscription_event: {
        Args: {
          p_cancel_at?: string;
          p_consent_id: string;
          p_customer_id?: string;
          p_occurred_at: string;
          p_period_end?: string;
          p_plan?: Database["public"]["Enums"]["billing_plan"];
          p_status: Database["public"]["Enums"]["subscription_status"];
          p_student_id: string;
          p_subscription_id: string;
        };
        Returns: boolean;
      };
      archive_class: { Args: { p_class_id: string }; Returns: undefined };
      assign_practice: {
        Args: { p_class_id: string; p_student_ids: string[]; p_unit_id: string };
        Returns: number;
      };
      class_parent_status: {
        Args: { p_class_id: string };
        Returns: {
          connected: boolean;
          student_id: string;
        }[];
      };
      class_practice: {
        Args: { p_class_id: string };
        Returns: {
          completed_at: string;
          created_at: string;
          score: number;
          student_id: string;
          unit_id: string;
        }[];
      };
      class_recent_attempts: {
        Args: { p_class_id: string };
        Returns: {
          answers: Json;
          completed_at: string;
          display_name: string;
          locale: string;
          questions: Json;
          score: number;
          source: string;
          student_id: string;
          unit_id: string;
          unit_title: Json;
        }[];
      };
      class_roster: {
        Args: { p_class_id: string };
        Returns: {
          display_name: string;
          grade: number;
          joined_at: string;
          student_id: string;
        }[];
      };
      class_student_progress: {
        Args: { p_class_id: string; p_student_id: string };
        Returns: Json;
      };
      class_student_report: {
        Args: { p_class_id: string; p_student_id: string };
        Returns: Json;
      };
      confirm_parent: {
        Args: { p_parent_name: string; p_token: string };
        Returns: string;
      };
      consume_ai_quota: {
        Args: { p_limit?: number; p_window_seconds?: number };
        Returns: number;
      };
      create_class: {
        Args: {
          p_academic_year: number;
          p_grade: number;
          p_name: string;
          p_subject_id: string;
        };
        Returns: {
          id: string;
          join_code: string;
        }[];
      };
      decide_teacher_application: {
        Args: {
          p_application_id: string;
          p_decision: Database["public"]["Enums"]["application_status"];
          p_reason: string;
        };
        Returns: undefined;
      };
      has_ai_access: { Args: Record<PropertyKey, never>; Returns: boolean };
      has_role: {
        Args: { r: Database["public"]["Enums"]["user_role"] };
        Returns: boolean;
      };
      join_class: {
        Args: { p_code: string };
        Returns: {
          class_id: string;
          class_name: string;
          grade: number;
          subject_id: string;
          teacher_name: string;
        }[];
      };
      leave_class: { Args: { p_class_id: string }; Returns: undefined };
      log_study_time: { Args: { p_seconds: number }; Returns: undefined };
      log_teacher_ai_call: {
        Args: {
          p_cache_read: number;
          p_cache_write: number;
          p_cost_usd: number;
          p_duration_ms: number;
          p_input: number;
          p_model: string;
          p_ok: boolean;
          p_output: number;
        };
        Returns: undefined;
      };
      mfe_normalize: { Args: { p: string }; Returns: string };
      ministry_insights: { Args: { p_days: number }; Returns: Json };
      ministry_overview: { Args: Record<PropertyKey, never>; Returns: Json };
      my_classes: {
        Args: Record<PropertyKey, never>;
        Returns: {
          archived: boolean;
          class_id: string;
          class_name: string;
          grade: number;
          joined_at: string;
          subject_id: string;
          teacher_name: string;
        }[];
      };
      my_parent_link: { Args: Record<PropertyKey, never>; Returns: Json };
      my_progress_insights: { Args: Record<PropertyKey, never>; Returns: Json };
      my_practice: {
        Args: Record<PropertyKey, never>;
        Returns: {
          assigned_at: string;
          unit_id: string;
        }[];
      };
      parent_link_state: { Args: { p_token: string }; Returns: Json };
      parent_report_by_token: {
        Args: { p_consent_id: string; p_token: string };
        Returns: Json;
      };
      remove_class_member: {
        Args: { p_class_id: string; p_student_id: string };
        Returns: undefined;
      };
      replace_parent_link: { Args: Record<PropertyKey, never>; Returns: Json };
      search_syllabus: {
        Args: {
          p_grade: number;
          p_limit?: number;
          p_locale: Database["public"]["Enums"]["locale_code"];
          p_min_rank?: number;
          p_query: string;
          p_relative_floor?: number;
          p_subjects: string[];
        };
        Returns: {
          content: string;
          document_title: string;
          grade_max: number;
          grade_min: number;
          heading: string;
          id: number;
          rank: number;
          source: Database["public"]["Enums"]["syllabus_source"];
          subject_id: string;
          unit_id: string;
        }[];
      };
      set_student_school: {
        Args: { p_school_id: string; p_status: string };
        Returns: undefined;
      };
      submit_teacher_application: {
        Args: {
          p_full_name: string;
          p_note: string;
          p_school_id: string;
          p_staff_number: string;
          p_subjects: string[];
        };
        Returns: string;
      };
    };
    Enums: {
      application_status: "pending" | "needs_info" | "approved" | "rejected";
      billing_plan: "monthly" | "yearly";
      bookmark_kind: "lesson" | "unit" | "message";
      chat_mode: "auto" | "explain" | "practice" | "homework" | "writing";
      chat_role: "user" | "assistant";
      lesson_status: "not_started" | "in_progress" | "completed";
      locale_code: "en" | "fr" | "mfe";
      mastery_level: "not_started" | "learning" | "mastered";
      revision_kind: "flashcards" | "quiz";
      subscription_status: "trialing" | "active" | "past_due" | "paused" | "canceled";
      syllabus_source: "official" | "teacher" | "generated";
      user_role: "student" | "teacher" | "ministry_admin";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      application_status: ["pending", "needs_info", "approved", "rejected"],
      billing_plan: ["monthly", "yearly"],
      bookmark_kind: ["lesson", "unit", "message"],
      chat_mode: ["auto", "explain", "practice", "homework", "writing"],
      chat_role: ["user", "assistant"],
      lesson_status: ["not_started", "in_progress", "completed"],
      locale_code: ["en", "fr", "mfe"],
      mastery_level: ["not_started", "learning", "mastered"],
      revision_kind: ["flashcards", "quiz"],
      subscription_status: ["trialing", "active", "past_due", "paused", "canceled"],
      syllabus_source: ["official", "teacher", "generated"],
      user_role: ["student", "teacher", "ministry_admin"],
    },
  },
} as const;
