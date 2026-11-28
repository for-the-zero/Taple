import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Field, FieldGroup, FieldLabel, FieldSet } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { ColorPicker, ColorPickerAlphaSlider, ColorPickerArea, ColorPickerContent, ColorPickerFormatSelect, ColorPickerHueSlider, ColorPickerInput, ColorPickerSwatch, ColorPickerTrigger } from "@/components/ui/color-picker";

import {
    Sheet as SheetIcon,
    Menu, Hand, MousePointer2, PenLine, SquaresUnite, SquareSplitHorizontal, Grid2x2Plus, Grid2x2X,
    Fullscreen, ZoomIn, ZoomOut,
    Undo, Redo, LetterB, Italic, Underline, Strikethrough, TextAlignStart, TextAlignCenter, TextAlignEnd, SquareDashed, BotMessageSquare,
    EyeOff, Eye, 
    CodeXml, House
} from "lucide-react";

import { useState, useEffect } from "react";

export function App() {

    const [isZh, setLang] = useState(false);
    useEffect(()=>{
        if(localStorage.getItem('flc-lang')){
            setLang(localStorage.getItem('flc-lang') === 'zh');
            return;
        };
        setLang(navigator.language.includes('zh'));
    },[]);

    return (
        <div className="flex h-screen">

            <aside className="flex w-14 flex-col items-center gap-1 border-r py-3 overflow-y-auto scrollbar-hide shrink-0">
                <TooltipProvider delayDuration={0}>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon"><Menu />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" side="right">
                            <DropdownMenuGroup>
                                {/* FileAccess API */}
                                {/* 默认存在localStorage taple2 */}
                                <DropdownMenuItem>打开</DropdownMenuItem>
                                <DropdownMenuItem>另存为</DropdownMenuItem>
                                <DropdownMenuItem>保存图片</DropdownMenuItem>
                                <DropdownMenuItem>恢复默认示例表格</DropdownMenuItem>
                                <DropdownMenuItem>复制JSON</DropdownMenuItem>
                                <DropdownMenuItem>粘贴JSON</DropdownMenuItem>
                                <DropdownMenuItem>Switch to English</DropdownMenuItem>
                                <DropdownMenuItem>转至旧版</DropdownMenuItem>
                                <DropdownMenuItem>关于</DropdownMenuItem>
                            </DropdownMenuGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Separator className="my-1 w-8" />
                    {/* 下面这三个可切换 */}
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><Hand />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">查看</TooltipContent>
                    </Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="default" size="icon"><MousePointer2 />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">选择</TooltipContent>
                    </Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><PenLine />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">编辑</TooltipContent>
                    </Tooltip>
                    <Separator className="my-1 w-8" />
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><SquaresUnite />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">合并单元格</TooltipContent>
                    </Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><SquareSplitHorizontal />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">分隔单元格</TooltipContent>
                    </Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><Grid2x2Plus />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">添加行/列</TooltipContent>
                    </Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><Grid2x2X />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">删除行/列</TooltipContent>
                    </Tooltip>
                    <div className="grow min-h-10"></div>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><ZoomIn />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">放大</TooltipContent>
                    </Tooltip>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><Fullscreen />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">100%</TooltipContent>
                    </Tooltip>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon">100%
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent side="right">
                            {/* 可修改值，不能输入非法内容，自动生效 */}
                            <InputGroup>
                                <InputGroupInput className="text-right" placeholder="100" />
                                <InputGroupAddon align="inline-end">%</InputGroupAddon>
                            </InputGroup>
                        </PopoverContent>
                    </Popover>
                    <Tooltip><TooltipTrigger asChild>
                        <Button variant="ghost" size="icon"><ZoomOut />
                        </Button></TooltipTrigger>
                        <TooltipContent side="right">缩小</TooltipContent>
                    </Tooltip>
                </TooltipProvider>
            </aside>

            {/* 整体有水平overflow的问题需要修复 */}
            <div className="flex flex-1 flex-col">
                {/* 顺便做一下鼠标纵向滚动也能横向滚动它的效果 */}
                <aside className="flex h-14 flex-row items-center gap-2 border-b px-3 overflow-x-auto scrollbar-hide">
                    <TooltipProvider delayDuration={0}>
                        <Tooltip>
                            {/* 注意disabled状态管理和快捷键触发 */}
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="ghost" size="icon"><Undo />
                                </Button></TooltipTrigger>
                                <TooltipContent side="bottom">撤销</TooltipContent>
                            </Tooltip>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="ghost" size="icon"><Redo />
                                </Button></TooltipTrigger>
                                <TooltipContent side="bottom">重做</TooltipContent>
                            </Tooltip>
                        </Tooltip>
                    </TooltipProvider>
                    <Separator orientation="vertical" className="mx-1 h-8"/>
                    <div className="flex flex-col gap-1 text-xs text-muted-foreground shrink-0">
                        <span>当前编辑：</span>
                        <span>全局</span>
                    </div>
                    <span className="text-sm text-muted-foreground shrink-0">字体</span>
                    {/* 字体选择器，读取本机字体，默认为空，选中字体没有对应字符时fallback到Wanted Sans Std和Noto Sans SC */}
                    <Select>
                        <SelectTrigger>
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectGroup>
                                <SelectItem key={'foo'} value={'bar'}></SelectItem>
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                    <span className="text-sm text-muted-foreground shrink-0">样式</span>
                    {/* varient default开ghost关 */}
                    <TooltipProvider delayDuration={0}>
                        <Tooltip><TooltipTrigger asChild>
                            <Button variant="ghost" size="icon"><LetterB />
                            </Button></TooltipTrigger>
                            <TooltipContent side="bottom">加粗</TooltipContent>
                        </Tooltip>
                        <Tooltip><TooltipTrigger asChild>
                            <Button variant="ghost" size="icon"><Italic />
                            </Button></TooltipTrigger>
                            <TooltipContent side="bottom">斜体</TooltipContent>
                        </Tooltip>
                        <Tooltip><TooltipTrigger asChild>
                            <Button variant="ghost" size="icon"><Underline />
                            </Button></TooltipTrigger>
                            <TooltipContent side="bottom">下划线</TooltipContent>
                        </Tooltip>
                        <Tooltip><TooltipTrigger asChild>
                            <Button variant="ghost" size="icon"><Strikethrough />
                            </Button></TooltipTrigger>
                            <TooltipContent side="bottom">删除线</TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                    <span className="text-sm text-muted-foreground shrink-0">字号</span>
                    <Input className="min-w-3"/>
                    <span className="text-sm text-muted-foreground shrink-0">文本方向</span>
                    {/* 高度始终居中，选然后文本整体水平居中，仅文本排列方向 */}
                    <ToggleGroup type="single">
                        <ToggleGroupItem value="left"><TextAlignStart /></ToggleGroupItem>
                        <ToggleGroupItem value="center"><TextAlignCenter /></ToggleGroupItem>
                        <ToggleGroupItem value="right"><TextAlignEnd /></ToggleGroupItem>
                    </ToggleGroup>
                    <span className="text-sm text-muted-foreground shrink-0">文本颜色</span>
                    <ColorPicker>
                        <ColorPickerTrigger className="p-0 m-0 border-2 h-6 w-6">
                            <ColorPickerSwatch className="p-0 m-0 border-0 h-5 w-6"/>
                        </ColorPickerTrigger>
                        <ColorPickerContent>
                            <ColorPickerArea />
                            <ColorPickerHueSlider />
                            <ColorPickerAlphaSlider />
                            <ColorPickerFormatSelect />
                            <ColorPickerInput />
                        </ColorPickerContent>
                    </ColorPicker>
                    <Separator orientation="vertical" className="mx-1 h-8"/>
                    <span className="text-sm text-muted-foreground shrink-0">画布样式</span>
                    <span className="text-sm text-muted-foreground shrink-0">分割线</span>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button variant="ghost" size="icon"><SquareDashed /></Button>
                        </PopoverTrigger>
                        <PopoverContent>
                            <FieldSet><FieldGroup>
                                <Field orientation="horizontal">
                                    <FieldLabel>启用单元格间分隔线</FieldLabel>
                                    <Switch />
                                </Field>
                                <Field>
                                    <FieldLabel>分割线长度</FieldLabel>
                                    <Slider />
                                </Field>
                                <Field>
                                    <FieldLabel>分割线宽度</FieldLabel>
                                    <Slider />
                                </Field>
                                <Field orientation="horizontal">
                                    <FieldLabel>分隔线颜色</FieldLabel>
                                    <ColorPicker>
                                        <ColorPickerTrigger className="p-0 m-0 border-2 h-6 w-6">
                                            <ColorPickerSwatch className="p-0 m-0 border-0 h-5 w-6"/>
                                        </ColorPickerTrigger>
                                        <ColorPickerContent>
                                            <ColorPickerArea />
                                            <ColorPickerHueSlider />
                                            <ColorPickerAlphaSlider />
                                            <ColorPickerFormatSelect />
                                            <ColorPickerInput />
                                        </ColorPickerContent>
                                    </ColorPicker>
                                </Field>
                            </FieldGroup></FieldSet>
                        </PopoverContent>
                    </Popover>
                    <span className="text-sm text-muted-foreground shrink-0">背景颜色</span>
                    <ColorPicker>
                        <ColorPickerTrigger className="p-0 m-0 border-2 h-6 w-6">
                            <ColorPickerSwatch className="p-0 m-0 border-0 h-5 w-6"/>
                        </ColorPickerTrigger>
                        <ColorPickerContent>
                            <ColorPickerArea />
                            <ColorPickerHueSlider />
                            <ColorPickerAlphaSlider />
                            <ColorPickerFormatSelect />
                            <ColorPickerInput />
                        </ColorPickerContent>
                    </ColorPicker>
                    <span className="text-sm text-muted-foreground shrink-0">渲染模式</span>
                    <ToggleGroup type="single">
                        <ToggleGroupItem value="cvs">Canvas</ToggleGroupItem>
                        <ToggleGroupItem value="svg">SVG</ToggleGroupItem>
                        <ToggleGroupItem value="hic">HTML-in-Canvas</ToggleGroupItem>
                    </ToggleGroup>
                    <Separator orientation="vertical" className="mx-1 h-8"/>
                    <Button variant="secondary"><BotMessageSquare data-icon="inline-start" />AI</Button>
                </aside>

                <main>
                    canvas
                </main>
            </div>

            <Dialog open={false}>
                <DialogContent>
                    <DialogHeader><DialogTitle>粘贴JSON</DialogTitle></DialogHeader>
                    {/* zod判断，自动invalid和按钮disabled */}
                    <Textarea />
                    <DialogFooter>
                        <Button>应用</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={false}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle className="flex flex-row justify-center items-center gap-2"><SheetIcon /><span className="text-2xl">Taple2</span></DialogTitle>
                        <DialogDescription>一个简单的表格，但是可以自由合并单元格</DialogDescription>
                    </DialogHeader>
                    <div className="flex flex-row gap-2 justify-center">
                        <TooltipProvider delayDuration={0}>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="outline" size="icon" onClick={()=>{window.open('https://github.com/for-the-zero/Taple')}}><CodeXml />
                                </Button></TooltipTrigger>
                                <TooltipContent side="bottom">查看</TooltipContent>
                            </Tooltip>
                            <Tooltip><TooltipTrigger asChild>
                                <Button variant="outline" size="icon" onClick={()=>{window.open('https://ftz.is-a.dev')}}><House />
                            </Button></TooltipTrigger>
                                <TooltipContent side="bottom">查看</TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    </div>
                </DialogContent>
            </Dialog>

            <Sheet open={false}>
                <SheetContent>
                    <Tabs defaultValue="chat" className="p-4">
                        <TabsList>
                            <TabsTrigger value="chat">AI模式</TabsTrigger>
                            <TabsTrigger value="settings">设置</TabsTrigger>
                        </TabsList>
                        <TabsContent value="chat">
                            {/* 用Shadcn AI Elements，自己看着办吧 */}
                        </TabsContent>
                        <TabsContent value="settings">
                            <FieldSet><FieldGroup className="gap-2">
                                {/* 要有一些非法值提示 */}
                                <Accordion type="multiple"><AccordionItem value="nope">
                                    <AccordionTrigger>CORS Proxy</AccordionTrigger>
                                    <AccordionContent>
                                        <RadioGroup defaultValue="none">
                                            <div className="flex items-center gap-3">
                                                <RadioGroupItem value="none"/>
                                                <Label>不需要</Label>
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <RadioGroupItem value="authors" />
                                                <Label>使用作者的实例</Label>
                                                {/* https://cors.forthezero.dpdns.org/?{full_url} */}
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <RadioGroupItem value="proxyscotch" />
                                                <Label>使用Hoppscotch的Proxyscotch</Label>
                                                {/* POST https://proxy.hoppscotch.io/ {"accessToken": "","wantsBinary": true,"url": "","method": "POST","headers": {"Authorization": "Bearer sk-xxx"},"params": {},"data": null} */}
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <RadioGroupItem value="custom" />
                                                <Label>自定义前缀</Label>
                                                <Input placeholder="https://cors.forthezero.dpdns.org/?{full_url}" />
                                            </div>
                                        </RadioGroup>
                                    </AccordionContent>
                                </AccordionItem></Accordion>
                                <Field>
                                    <FieldLabel>BaseURL</FieldLabel>
                                    <Input placeholder="http://localhost:5000/v1" />
                                </Field>
                                <Field>
                                    <FieldLabel>Key</FieldLabel>
                                    <InputGroup>
                                        <InputGroupInput type="password" placeholder="sk-xxx"/>
                                        <InputGroupAddon align="inline-end">
                                            <EyeOff />
                                        </InputGroupAddon>
                                    </InputGroup>
                                </Field>
                                <Field>
                                    <FieldLabel>模型</FieldLabel>
                                    <Input placeholder="deepseek-v4.1-flash-1017" />
                                </Field>
                                <Button className="mt-4">保存</Button>
                            </FieldGroup></FieldSet>
                        </TabsContent>
                    </Tabs>
                </SheetContent>
            </Sheet>

        </div>
    );
}

export default App;