import { ToolDefinition } from '../types/tools';
import { MergeTool } from './tools/organize/MergeTool';
import { SplitTool } from './tools/organize/SplitTool';
import { RemovePagesTool } from './tools/organize/RemovePagesTool';
import { ExtractPagesTool } from './tools/organize/ExtractPagesTool';
import { OrganizePagesTool } from './tools/organize/OrganizePagesTool';
import { SplitHalfPageTool } from './tools/organize/SplitHalfPageTool';
import { NupTool } from './tools/organize/NupTool';
import { ScanToPdfTool } from './tools/organize/ScanToPdfTool';
import { JpgToPdfTool } from './tools/convert/JpgToPdfTool';
import { PdfToJpgTool } from './tools/convert/PdfToJpgTool';
import { ScanToWordTool } from './tools/convert/ScanToWordTool';
import { RotateTool } from './tools/edit/RotateTool';
import { PageNumbersTool } from './tools/edit/PageNumbersTool';
import { WatermarkTool } from './tools/edit/WatermarkTool';
import { CropPdfTool } from './tools/edit/CropPdfTool';
import { EditPdfTool } from './tools/edit/EditPdfTool';
import { PdfFormTool } from './tools/edit/PdfFormTool';

interface ToolRunnerProps {
  tool: ToolDefinition;
  onBack: () => void;
  initialFile?: File | null;
}

export function ToolRunner({ tool, onBack, initialFile }: ToolRunnerProps) {
  switch (tool.id) {
    case 'merge':
      return <MergeTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'split':
      return <SplitTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'remove-pages':
      return <RemovePagesTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'extract-pages':
      return <ExtractPagesTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'organize':
      return <OrganizePagesTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'split-half':
      return <SplitHalfPageTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'n-up':
      return <NupTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'scan-to-pdf':
      return <ScanToPdfTool tool={tool} onBack={onBack} />;
    case 'jpg-to-pdf':
      return <JpgToPdfTool tool={tool} onBack={onBack} />;
    case 'pdf-to-jpg':
      return <PdfToJpgTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'scan-to-word':
      return <ScanToWordTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'rotate':
      return <RotateTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'page-numbers':
      return <PageNumbersTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'watermark':
      return <WatermarkTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'crop':
      return <CropPdfTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'edit-pdf':
      return <EditPdfTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    case 'pdf-form':
      return <PdfFormTool tool={tool} onBack={onBack} initialFile={initialFile} />;
    default:
      return null;
  }
}
