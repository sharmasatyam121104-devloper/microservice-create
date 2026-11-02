export interface ExampleItem {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateExampleInput {
  title: string;
  description: string;
}
